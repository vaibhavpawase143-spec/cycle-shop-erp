import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pwPath = path.resolve('qa-e2e/node_modules/playwright');
const { chromium } = require(pwPath);

const BASE_URL = process.env.DEMO_BASE_URL || 'http://140.245.24.81';
const DEMO_TOKEN = process.env.DEMO_TOKEN || '';
const LANG = (process.env.DEMO_LANG || 'mr').toLowerCase() === 'en' ? 'en' : 'mr';
const OUTPUT_MP4 = path.resolve(
  process.env.DEMO_OUTPUT_MP4 || `dist-electron/cyclepro_erp_demo_${LANG}_2026.mp4`
);
const AUDIO_DIR = path.resolve(`scripts/.tmp-demo-audio/${LANG}`);
const AUDIO_MIX = path.join(AUDIO_DIR, 'narration_mix.m4a');
const TIMINGS_PATH = path.join(AUDIO_DIR, 'timings.json');
const RAW_VIDEO_DIR = path.resolve(`scripts/.tmp-demo-video-${LANG}`);

if (!DEMO_TOKEN) {
  console.error('Missing DEMO_TOKEN environment variable for Demo Cycle Mart (CSM-DEMO-87C186).');
  process.exit(1);
}

const timingsData = fs.existsSync(TIMINGS_PATH)
  ? JSON.parse(fs.readFileSync(TIMINGS_PATH, 'utf8'))
  : { scenes: {} };

function sceneMs(key, fallbackMs) {
  const sec = timingsData?.scenes?.[key]?.duration_sec;
  return sec ? Math.round(sec * 1000) : fallbackMs;
}

const CAPTIONS = {
  mr: {
    '02_dashboard': ['डॅशबोर्ड', 'आजची विक्री, उपलब्ध स्टॉक आणि उधारीचा सारांश — एका नजरेत'],
    '03_stock': ['स्टॉक व फ्रेम', 'प्रत्येक सायकल व ई-सायकलचा फ्रेम आणि बॅटरी सिरियल नंबर ट्रॅक होतो'],
    '04_pos_customer': ['POS बिलिंग (F2)', 'ग्राहकाचे नाव व अनिवार्य १०-अंकी मोबाईल नंबर टाका'],
    '05_pos_stock': ['लाईव्ह स्टॉक', 'स्टॉकमधून सायकल निवडा — मॉडेल, साईज व GST आपोआप येतो'],
    '06_pos_payment': ['स्मार्ट पेमेंट', 'Auto-Cash तयार — UPI, उधार (Due) किंवा Split एका क्लिकमध्ये'],
    '07_pos_print': ['Save & Print (F4)', 'स्वच्छ GST टॅक्स इनव्हॉइस — A4, A5 आणि थर्मल प्रिंटसाठी तयार'],
    '08_ledger_reports': ['उधारी, GST व बॅकअप', 'ग्राहक उधारी, GST रिपोर्ट्स आणि AES-256 गुगल ड्राईव्ह ऑटो-बॅकअप'],
  },
  en: {
    '02_dashboard': ['Dashboard', 'Today’s sales, live stock summary & pending dues at a glance'],
    '03_stock': ['Stock & Serials', 'Brand, Model / Size, unique Frame No. & E-Cycle Battery tracking'],
    '04_pos_customer': ['POS Billing (F2)', 'Enter Customer Name & mandatory 10-digit Mobile No.'],
    '05_pos_stock': ['Live Stock Pick', 'Pick available cycle from stock — Model / Size & GST auto-calculate'],
    '06_pos_payment': ['Smart Payment', 'Auto-Cash pre-filled — 1-click switch to UPI, Due, or Split'],
    '07_pos_print': ['Save & Print (F4)', 'Clean GST Tax Invoice ready for A4, A5 & 80mm thermal print'],
    '08_ledger_reports': ['Ledger, GST & Backup', 'Customer Udhar, GST reports & AES-256 Google Drive auto-backup'],
  },
};

const CARDS = {
  mr: {
    intro: {
      tag: 'Tech Vision • CyclePro ERP',
      title: 'CyclePro ERP — सायकल व ई-सायकल शोरूमसाठी स्मार्ट बिलिंग व स्टॉक ERP',
      subtitle: 'फास्ट POS बिलिंग • फ्रेम व बॅटरी ट्रॅकिंग • उधारी लेजर • AES-256 ऑटो-बॅकअप',
      footer: 'लाईव्ह डेमो: Demo Cycle Mart (CSM-DEMO-87C186)',
    },
    outro: {
      tag: 'आजच ७ दिवसांचा मोफत ट्रायल सुरू करा',
      title: '7-Day Free Trial & Live Demo — Reply DEMO',
      subtitle: 'त्वरित शोरूम सेटअप आणि डेटा मायग्रेशनसाठी कॉल किंवा WhatsApp करा',
      footer: '+91 96993 53648  •  +91 96042 31760  •  +91 76660 84107',
    },
  },
  en: {
    intro: {
      tag: 'Tech Vision • CyclePro ERP',
      title: 'CyclePro ERP — Smart Billing, Stock & Auto-Backup for Cycle Showrooms',
      subtitle: 'Fast POS Billing • Frame & Battery Serials • Udhar Ledger • AES-256 Cloud Backup',
      footer: 'Live Walkthrough: Demo Cycle Mart (CSM-DEMO-87C186)',
    },
    outro: {
      tag: 'Start Your 7-Day Free Trial Today',
      title: '7-Day Free Trial & Live Demo — Reply DEMO',
      subtitle: 'Call or WhatsApp our team for instant showroom setup & data migration',
      footer: '+91 96993 53648  •  +91 96042 31760  •  +91 76660 84107',
    },
  },
};

const OVERLAY_CSS = `
  ::-webkit-scrollbar { display: none !important; }
  * { scrollbar-width: none !important; }
  main { padding-bottom: 62px !important; }
  #cp-demo-cursor {
    position: fixed;
    width: 26px;
    height: 26px;
    border-radius: 9999px;
    border: 3px solid #f59e0b;
    background: rgba(245, 158, 11, 0.16);
    box-shadow: 0 0 0 4px rgba(15, 61, 145, 0.18);
    pointer-events: none;
    z-index: 2147483645;
    transform: translate(-50%, -50%) scale(1);
    transition: left 0.12s linear, top 0.12s linear, transform 0.16s ease, opacity 0.2s ease;
    opacity: 0;
  }
  #cp-demo-cursor.clicking {
    transform: translate(-50%, -50%) scale(1.45);
    border-color: #10b981;
    background: rgba(16, 185, 129, 0.25);
  }
  #cp-demo-caption {
    position: fixed;
    left: 50%;
    bottom: 10px;
    transform: translateX(-50%);
    z-index: 2147483646;
    background: rgba(15, 23, 42, 0.92);
    color: #f8fafc;
    border: 1px solid rgba(148, 163, 184, 0.35);
    border-radius: 9999px;
    padding: 6px 20px;
    font-family: system-ui, -apple-system, 'Segoe UI', 'Noto Sans Devanagari', sans-serif;
    font-size: 15px;
    font-weight: 600;
    line-height: 1.3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    box-shadow: 0 10px 28px rgba(15, 23, 42, 0.35);
    backdrop-filter: blur(8px);
    pointer-events: none;
    display: none;
    max-width: 90vw;
  }
  #cp-demo-caption .cp-badge {
    display: inline-block;
    background: #0F3D91;
    color: #ffffff;
    border-radius: 9999px;
    padding: 2px 10px;
    margin-right: 10px;
    font-size: 12px;
    font-weight: 700;
    letter-spacing: 0.04em;
    flex-shrink: 0;
  }
  #cp-demo-card {
    position: fixed;
    inset: 0;
    z-index: 2147483647;
    background: radial-gradient(circle at 20% 20%, #1e40af 0%, #0f172a 72%);
    color: #ffffff;
    display: none;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    text-align: center;
    padding: 64px;
    font-family: system-ui, -apple-system, 'Segoe UI', 'Noto Sans Devanagari', sans-serif;
  }
`;

async function ensureOverlay(page) {
  await page.evaluate((css) => {
    if (!document.getElementById('cp-demo-style')) {
      const style = document.createElement('style');
      style.id = 'cp-demo-style';
      style.textContent = css;
      document.head.appendChild(style);
    }
    if (!document.getElementById('cp-demo-cursor')) {
      const cur = document.createElement('div');
      cur.id = 'cp-demo-cursor';
      document.body.appendChild(cur);
    }
    if (!document.getElementById('cp-demo-caption')) {
      const cap = document.createElement('div');
      cap.id = 'cp-demo-caption';
      document.body.appendChild(cap);
    }
    if (!document.getElementById('cp-demo-card')) {
      const card = document.createElement('div');
      card.id = 'cp-demo-card';
      document.body.appendChild(card);
    }
  }, OVERLAY_CSS);
}

async function setCaption(page, key) {
  const pair = CAPTIONS[LANG][key];
  await ensureOverlay(page);
  await page.evaluate((p) => {
    const el = document.getElementById('cp-demo-caption');
    if (!el) return;
    if (!p) {
      el.style.display = 'none';
      return;
    }
    el.innerHTML = `<span class="cp-badge">${p[0]}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${p[1]}</span>`;
    el.style.display = 'inline-flex';
    el.style.alignItems = 'center';
  }, pair || null);
}

async function showTitleCard(page, { tag, title, subtitle, footer }) {
  await ensureOverlay(page);
  await setCaption(page, null);
  await page.evaluate(({ tg, ti, sub, ft }) => {
    const card = document.getElementById('cp-demo-card');
    if (!card) return;
    card.innerHTML = `
      <div style="border:1px solid rgba(147,197,253,0.35);background:rgba(30,58,138,0.45);padding:8px 22px;border-radius:9999px;font-size:16px;font-weight:700;letter-spacing:0.06em;color:#93c5fd;margin-bottom:28px;">
        ${tg}
      </div>
      <h1 style="font-size:52px;font-weight:800;line-height:1.18;max-width:1180px;margin:0 0 22px 0;color:#ffffff;">
        ${ti}
      </h1>
      <p style="font-size:25px;line-height:1.45;max-width:980px;margin:0 0 36px 0;color:#cbd5e1;font-weight:500;">
        ${sub}
      </p>
      <div style="font-size:22px;font-weight:700;color:#fbbf24;background:rgba(15,23,42,0.55);border:1px solid rgba(251,191,36,0.35);padding:14px 32px;border-radius:16px;">
        ${ft}
      </div>
    `;
    card.style.display = 'flex';
  }, { tg: tag, ti: title, sub: subtitle, ft: footer });
}

async function hideTitleCard(page) {
  await ensureOverlay(page);
  await page.evaluate(() => {
    const card = document.getElementById('cp-demo-card');
    if (card) card.style.display = 'none';
  });
}

async function waitRemaining(page, sceneStartMs, targetDurationMs) {
  const elapsed = Date.now() - sceneStartMs;
  const rem = targetDurationMs - elapsed;
  if (rem > 50) await page.waitForTimeout(rem);
}

async function moveAndClick(page, locator, { click = true, pauseMs = 600 } = {}) {
  await locator.waitFor({ state: 'visible', timeout: 15000 });
  await locator.scrollIntoViewIfNeeded().catch(() => {});
  const box = await locator.boundingBox();
  if (box) {
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.evaluate(({ cx, cy }) => {
      const cur = document.getElementById('cp-demo-cursor');
      if (cur) {
        cur.style.opacity = '1';
        cur.style.left = `${cx}px`;
        cur.style.top = `${cy}px`;
      }
    }, { cx: x, cy: y });
    await page.mouse.move(x, y, { steps: 16 });
    await page.waitForTimeout(200);
    if (click) {
      await page.evaluate(() => {
        const cur = document.getElementById('cp-demo-cursor');
        if (cur) cur.classList.add('clicking');
      });
      await locator.click();
      await page.waitForTimeout(180);
      await page.evaluate(() => {
        const cur = document.getElementById('cp-demo-cursor');
        if (cur) cur.classList.remove('clicking');
      });
    }
  } else if (click) {
    await locator.click();
  }
  if (pauseMs > 0) await page.waitForTimeout(pauseMs);
}

async function typeSlowly(page, locator, text, pauseMs = 500) {
  await moveAndClick(page, locator, { click: true, pauseMs: 180 });
  await locator.fill('');
  await page.keyboard.type(text, { delay: 55 });
  if (pauseMs > 0) await page.waitForTimeout(pauseMs);
}

async function main() {
  fs.mkdirSync(RAW_VIDEO_DIR, { recursive: true });
  fs.mkdirSync(path.dirname(OUTPUT_MP4), { recursive: true });

  const chromePaths = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ].filter(Boolean);
  const executablePath = chromePaths.find((p) => fs.existsSync(p));

  const browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    headless: true,
    slowMo: 30,
    args: ['--window-size=1920,1080', '--disable-dev-shm-usage'],
  });

  const context = await browser.newContext({
    viewport: { width: 1920, height: 1080 },
    deviceScaleFactor: 1,
    recordVideo: {
      dir: RAW_VIDEO_DIR,
      size: { width: 1920, height: 1080 },
    },
  });

  await context.addInitScript(({ tok, lng }) => {
    try {
      localStorage.setItem('token', tok);
      localStorage.setItem('cyclepro_lang', lng);
    } catch {}
  }, { tok: DEMO_TOKEN, lng: LANG });

  const recordStartTs = Date.now();
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Network.setCacheDisabled', { cacheDisabled: true });

  let trimStartSec = 0;

  try {
    // Wait until session restore / dashboard is completely ready BEFORE starting Scene 1
    await page.goto(`${BASE_URL}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await page.locator('aside a[href="/stock"]').first().waitFor({ state: 'visible', timeout: 45000 });
    await page.waitForTimeout(500);

    // 01. Intro Card (trim everything before this frame!)
    await showTitleCard(page, CARDS[LANG].intro);
    trimStartSec = Math.max(0, (Date.now() - recordStartTs) / 1000);
    let t0 = Date.now();
    await waitRemaining(page, t0, sceneMs('01_intro', 8000));
    await hideTitleCard(page);

    // 02. Dashboard Overview
    t0 = Date.now();
    await setCaption(page, '02_dashboard');
    await page.waitForTimeout(1600);
    const adminGroupBtn = page.locator('aside button').last();
    if (await adminGroupBtn.isVisible().catch(() => false)) {
      await moveAndClick(page, adminGroupBtn, { pauseMs: 1200 });
      await moveAndClick(page, adminGroupBtn, { pauseMs: 1200 });
    }
    await waitRemaining(page, t0, sceneMs('02_dashboard', 8000));

    // 03. Stock & Frame/Battery Tracking
    t0 = Date.now();
    await setCaption(page, '03_stock');
    await moveAndClick(page, page.locator('aside a[href="/stock"]').first(), { pauseMs: 1800 });
    const stockSearch = page.locator('input[placeholder*="Search" i], input[placeholder*="Frame" i], input[placeholder*="शोध" i]').first();
    if (await stockSearch.isVisible().catch(() => false)) {
      await typeSlowly(page, stockSearch, 'Hero', 1800);
      await stockSearch.fill('');
    }
    await waitRemaining(page, t0, sceneMs('03_stock', 9000));

    // 04. POS Billing — Customer + Mandatory Mobile
    t0 = Date.now();
    await setCaption(page, '04_pos_customer');
    await moveAndClick(page, page.locator('aside a[href="/sales/new"]').first(), { pauseMs: 1400 });
    const custNameInput = page.locator('input[aria-label="Customer Name"]');
    await typeSlowly(page, custNameInput, LANG === 'mr' ? 'अमित मोरे' : 'Aarav Kulkarni', 700);
    const custMobileInput = page.locator('input[aria-label="Customer Mobile Number"]');
    await typeSlowly(page, custMobileInput, '9823011223', 800);
    await waitRemaining(page, t0, sceneMs('04_pos_customer', 8500));

    // 05. POS Billing — Select Cycle from Live Stock
    t0 = Date.now();
    await setCaption(page, '05_pos_stock');
    const selectStockBtn = page.locator('button:has(svg.lucide-package-search), button:has-text("Select From Stock"), button:has-text("स्टॉक")').first();
    await moveAndClick(page, selectStockBtn, { pauseMs: 900 });
    const firstStockCard = page.locator('button:has-text("+ Add")').first();
    await firstStockCard.waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    if (await firstStockCard.isVisible().catch(() => false)) {
      await moveAndClick(page, firstStockCard, { pauseMs: 1400 });
    } else {
      const priceInput = page.locator('input[data-row-price="0"]').first();
      await typeSlowly(page, priceInput, '6800', 1000);
    }
    await waitRemaining(page, t0, sceneMs('05_pos_stock', 9000));

    // 06. POS Billing — Auto-Cash & UPI / Due / Cash Switch
    t0 = Date.now();
    await setCaption(page, '06_pos_payment');
    const upiBtn = page.locator('button', { hasText: /^UPI$/ }).first();
    const dueBtn = page.locator('button', { hasText: /^(Due|उधार)$/ }).first();
    const cashBtn = page.locator('button', { hasText: /^(Cash|रोख)$/ }).first();
    if (await upiBtn.isVisible().catch(() => false)) {
      await page.waitForTimeout(1000);
      await moveAndClick(page, upiBtn, { pauseMs: 1100 });
      await moveAndClick(page, dueBtn, { pauseMs: 1100 });
      await moveAndClick(page, cashBtn, { pauseMs: 1200 });
    }
    await waitRemaining(page, t0, sceneMs('06_pos_payment', 9000));

    // 07. POS Billing — Save & Print Bill (F4) + Invoice Preview
    t0 = Date.now();
    await setCaption(page, '07_pos_print');
    const savePrintBtn = page.locator('button[type="submit"]', { hasText: /Save & Print Bill/i }).first();
    await moveAndClick(page, savePrintBtn, { pauseMs: 2200 });
    const portal = page.locator('#invoice-print-portal-root');
    await portal.waitFor({ state: 'visible', timeout: 10000 }).catch(() => {});
    await waitRemaining(page, t0, sceneMs('07_pos_print', 8500));

    if (await portal.isVisible().catch(() => false)) {
      await page.evaluate(() => {
        const btns = Array.from(document.querySelectorAll('#invoice-print-portal-root button'));
        const closeBtn = btns.find((b) => /close|बंद/i.test(b.textContent || b.getAttribute('aria-label') || '')) || btns[btns.length - 1];
        if (closeBtn) closeBtn.click();
      });
      await page.waitForTimeout(500);
    }

    // 08. Populated Ledger, GST & Reports + Topbar Auto-Backup
    t0 = Date.now();
    await setCaption(page, '08_ledger_reports');
    await moveAndClick(page, page.locator('aside a[href="/ledger"]').first(), { pauseMs: 2200 });
    const gstLink = page.locator('aside a[href="/gst"]').first();
    if (await gstLink.isVisible().catch(() => false)) {
      await moveAndClick(page, gstLink, { pauseMs: 2200 });
    }
    const reportsLink = page.locator('aside a[href="/reports"]').first();
    if (await reportsLink.count().catch(() => 0) > 0) {
      await moveAndClick(page, reportsLink, { pauseMs: 1800 });
    } else {
      await page.goto(`${BASE_URL}/reports`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      await page.waitForTimeout(1800);
    }
    const topBackupBtn = page.locator('header button[title*="Backup" i], header button:has-text("Backup")').first();
    if (await topBackupBtn.isVisible().catch(() => false)) {
      await moveAndClick(page, topBackupBtn, { click: false, pauseMs: 1200 });
    }
    await waitRemaining(page, t0, sceneMs('08_ledger_reports', 12000));

    // 09. Outro Card
    t0 = Date.now();
    await showTitleCard(page, CARDS[LANG].outro);
    await waitRemaining(page, t0, sceneMs('09_outro', 9500));
  } finally {
    const video = page.video();
    await context.close();
    await browser.close();

    if (video) {
      const rawWebm = await video.path();
      const hasAudio = fs.existsSync(AUDIO_MIX);
      const args = [
        '-y',
        '-ss',
        trimStartSec.toFixed(3),
        '-i',
        rawWebm,
        ...(hasAudio ? ['-i', AUDIO_MIX] : []),
        '-vf',
        'fps=30,scale=1920:1080:flags=lanczos',
        '-c:v',
        'libx264',
        '-pix_fmt',
        'yuv420p',
        '-crf',
        '18',
        '-preset',
        'slow',
        ...(hasAudio ? ['-map', '0:v:0', '-map', '1:a:0', '-c:a', 'copy', '-shortest'] : []),
        '-movflags',
        '+faststart',
        OUTPUT_MP4,
      ];
      execFileSync('ffmpeg', args, { stdio: 'inherit' });
    }
    fs.rmSync(RAW_VIDEO_DIR, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
