#!/usr/bin/env node
/**
 * Reproducible zero-dependency PDF generator for:
 *   docs/CyclePro_ERP_User_Manual.pdf
 * Branded by Tech Vision — CyclePro ERP Complete User Manual.
 */
const fs = require('fs');
const path = require('path');

const OUTPUT_PATH = path.resolve(__dirname, '../docs/CyclePro_ERP_User_Manual.pdf');

function pdfEscape(str) {
  return String(str || '')
    .replace(/[^\x20-\x7E]/g, (ch) => {
      if (ch === '₹') return 'Rs.';
      if (ch === '—' || ch === '–') return '-';
      if (ch === '•') return '*';
      if (ch === '©') return '(c)';
      if (ch === '→') return '->';
      return ' ';
    })
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapText(text, maxChars = 84) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ' ' + word;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines.length > 0 ? lines : [''];
}

const SECTIONS = [
  {
    title: '1. Welcome to CyclePro ERP by Tech Vision',
    blocks: [
      { type: 'p', text: 'CyclePro ERP is an offline-first desktop billing, inventory, GST accounting, and multi-firm management platform built specifically for Indian Cycle & E-Cycle showrooms by Tech Vision.' },
      { type: 'h2', text: 'System Requirements (Windows PC)' },
      { type: 'b', text: 'Operating System: Windows 10 or Windows 11 (64-bit)' },
      { type: 'b', text: 'Processor & RAM: Intel Core i3 / AMD Ryzen 3 or higher, 8 GB RAM recommended' },
      { type: 'b', text: 'Storage: 500 MB free disk space for application, QR labels, and local encrypted backups' },
      { type: 'b', text: 'Database: PostgreSQL 16 (local service running on port 5432, database: cycle_shop_erp)' },
      { type: 'b', text: 'Printers (Optional): A4 Laser/Inkjet Printer and/or 80mm / 50x30mm Thermal Label Printer' },
    ],
  },
  {
    title: '2. Windows Installation & First-Time Launch',
    blocks: [
      { type: 'b', text: 'Step 1: Install PostgreSQL 16 on the shop Windows PC and create database "cycle_shop_erp".' },
      { type: 'b', text: 'Step 2: Double-click CyclePro-ERP-Setup-1.0.0.exe and complete the installation wizard.' },
      { type: 'b', text: 'Step 3: On first launch, CyclePro automatically creates %APPDATA%\\CyclePro\\.env from the production template.' },
      { type: 'b', text: 'Step 4: Open %APPDATA%\\CyclePro\\.env, set DB_PASSWORD, JWT_SECRET, and BACKUP_ENCRYPTION_KEY, then restart CyclePro ERP.' },
      { type: 'b', text: 'Step 5: Database migrations run automatically on startup via autoMigrate — no manual SQL commands are required.' },
    ],
  },
  {
    title: '3. Free Trial (Demo Company) vs Registered License Activation',
    blocks: [
      { type: 'p', text: 'New users can click "Start Free Trial (Instant Demo Company)" on the Login screen to explore CyclePro ERP immediately with pre-loaded sample cycles, suppliers, and customers.' },
      { type: 'h2', text: 'Converting to a Registered Shop & Activating License' },
      { type: 'b', text: 'Open License & Plan in the sidebar and click "Register Actual Shop / Activate License".' },
      { type: 'b', text: 'Enter your shop details and verify your owner email address using the 6-digit Email OTP.' },
      { type: 'b', text: 'Copy your unique Shop Code (e.g. CSM-XXXX) and share it with Tech Vision Super Admin.' },
      { type: 'b', text: 'Enter the shop-bound HMAC-SHA256 license key (format: CPRO-XXXX-XXXX-XXXX) and click Activate.' },
      { type: 'p', text: 'Note: License keys are cryptographically bound to your Shop Code and validated offline.' },
    ],
  },
  {
    title: '4. Core Showroom Workflows (Step-by-Step)',
    blocks: [
      { type: 'h2', text: 'A. Bulk Cycle Stock & QR Sticker Printing' },
      { type: 'b', text: 'Go to Stock & Frame No. -> click "Bulk Add Cycles".' },
      { type: 'b', text: 'Choose Auto-Series Generator (Prefix, Start No., Padding, Quantity) or Rapid Barcode Scanner mode.' },
      { type: 'b', text: 'Click "Save & Print All QR Labels" to print 50x30mm thermal stickers or A4 3x8 sticker sheets.' },
      { type: 'h2', text: 'B. Fast POS Billing, Custom Fields & WhatsApp Invoice' },
      { type: 'b', text: 'Press F2 or open POS Billing. Scan the cycle QR sticker or search by Frame Number.' },
      { type: 'b', text: 'Fill any shop-configured Custom Dynamic Bill Fields (e.g. Salesman Name, Helmet Included).' },
      { type: 'b', text: 'Enter Split Payments (Cash / UPI / Bank / Card); unpaid balance automatically posts to Customer Udhar.' },
      { type: 'b', text: 'Print A4/80mm Thermal bill or click "Send on WhatsApp" for one-click customer bill sharing.' },
      { type: 'h2', text: 'C. Kaccha Bill (Estimations) & Customer Udhar Ledger' },
      { type: 'b', text: 'Create quotations in Sales -> Quotations / Kaccha Bill without deducting cycle stock.' },
      { type: 'b', text: 'Convert open estimations to a confirmed GST/Non-GST invoice in one click.' },
      { type: 'b', text: 'Record partial or full Udhar recoveries under Ledger & Payments or Customers.' },
      { type: 'h2', text: 'D. E-Cycle Battery, Motor & Charger Serial Tracking' },
      { type: 'b', text: 'For electric models, record Battery, Motor, and Charger serial numbers at inward/stock entry.' },
      { type: 'b', text: 'Use "Replace Part" in Stock Drawer to log warranty replacements with full audit history.' },
    ],
  },
  {
    title: '5. Staff Payroll, Marathi UI, Themes & Keyboard Shortcuts',
    blocks: [
      { type: 'b', text: 'Staff & Roles: Add Cashiers/Managers with granular module permissions, mark daily attendance, and calculate monthly earned salary minus advances.' },
      { type: 'b', text: 'Marathi Language Switch: Click the EN / मराठी button in the top header anytime to switch the entire ERP interface between English and Marathi.' },
      { type: 'b', text: 'Theme & Audio: Toggle Light / Dark mode from the header and configure Startup Chime & Voice Welcome in Settings -> UX Preferences.' },
      { type: 'b', text: 'Custom Bill Fields: Add custom text/number/dropdown fields in Settings -> Billing & Invoice.' },
      { type: 'h2', text: 'Keyboard Shortcuts' },
      { type: 'b', text: 'F2  -> Open / Start New POS Bill' },
      { type: 'b', text: 'F4  -> Open Purchases / Save & Print Bill' },
      { type: 'b', text: 'F8  -> Save Kaccha Bill / Estimation' },
    ],
  },
  {
    title: '6. Reports, AES-256 Backups & Oracle VPS Vault',
    blocks: [
      { type: 'b', text: 'Reports & Analytics: Includes the flagship All-Shop Cycle Overview (Source -> Sale -> Profit), Sales Register, Stock Aging, Daily Cashbook, P&L Statement, and GSTR-1 / GSTR-2 / GSTR-3B.' },
      { type: 'b', text: 'Local AES-256-GCM Backups: Encrypted .enc snapshots are stored in %APPDATA%\\CyclePro\\backups and can be verified monthly with DR Testing.' },
      { type: 'b', text: 'Automatic Oracle VPS Backup Vault: For Registered & Active Licensed shops, encrypted snapshots sync automatically in the background to the Tech Vision Oracle VPS vault (keeping shop_info.json + latest_backup.enc).' },
      { type: 'h2', text: 'Tech Vision Support Contacts' },
      { type: 'b', text: 'Support Phone: +91 90000 00000 (Configure SUPPORT_PHONE in .env)' },
      { type: 'b', text: 'WhatsApp Support: +91 90000 00000 (Configure SUPPORT_WHATSAPP in .env)' },
      { type: 'b', text: 'Support Email: admin@cyclepro.in (Configure SUPPORT_EMAIL in .env)' },
    ],
  },
];

function buildPdfBuffer() {
  const pageWidth = 595.28; // A4
  const pageHeight = 841.89;
  const marginX = 48;
  const topY = 780;
  const bottomY = 56;

  const pages = [];
  let ops = [];
  let y = topY;

  function drawHeaderBanner() {
    // Top navy bar
    ops.push('0.059 0.239 0.569 rg');
    ops.push(`0 ${pageHeight - 44} ${pageWidth} 44 re f`);
    ops.push('1 1 1 rg');
    ops.push('BT /F2 13 Tf 48 ' + (pageHeight - 28).toFixed(2) + ' Td (CyclePro ERP by Tech Vision - Complete User Manual) Tj ET');
    ops.push('0 0 0 rg');
    y = pageHeight - 72;
  }

  function newPage() {
    if (ops.length > 0) pages.push(ops.join('\n'));
    ops = [];
    drawHeaderBanner();
  }

  function ensureSpace(needed) {
    if (y - needed < bottomY) {
      newPage();
    }
  }

  // Cover banner on page 1
  drawHeaderBanner();
  ops.push('0.94 0.96 1.0 rg');
  ops.push(`${marginX} ${y - 68} ${pageWidth - marginX * 2} 64 re f`);
  ops.push('0.059 0.239 0.569 rg');
  ops.push(`BT /F2 18 Tf ${marginX + 14} ${y - 26} Td (CyclePro ERP - User & Operations Manual) Tj ET`);
  ops.push('0.25 0.30 0.38 rg');
  ops.push(`BT /F1 10 Tf ${marginX + 14} ${y - 46} Td (Offline-First Cycle & E-Cycle Showroom ERP | Version 1.0.0 | Published by Tech Vision) Tj ET`);
  ops.push('0 0 0 rg');
  y -= 88;

  for (const sec of SECTIONS) {
    ensureSpace(34);
    ops.push('0.059 0.239 0.569 rg');
    ops.push(`BT /F2 13 Tf ${marginX} ${y.toFixed(2)} Td (${pdfEscape(sec.title)}) Tj ET`);
    y -= 6;
    ops.push('0.80 0.85 0.92 RG 0.8 w');
    ops.push(`${marginX} ${y.toFixed(2)} m ${pageWidth - marginX} ${y.toFixed(2)} l S`);
    ops.push('0 0 0 rg');
    y -= 16;

    for (const block of sec.blocks) {
      if (block.type === 'h2') {
        ensureSpace(22);
        ops.push('0.10 0.16 0.28 rg');
        ops.push(`BT /F2 10.5 Tf ${marginX} ${y.toFixed(2)} Td (${pdfEscape(block.text)}) Tj ET`);
        ops.push('0 0 0 rg');
        y -= 15;
      } else if (block.type === 'b') {
        const wrapped = wrapText(block.text, 82);
        ensureSpace(wrapped.length * 13 + 4);
        wrapped.forEach((line, idx) => {
          const prefix = idx === 0 ? '* ' : '  ';
          ops.push('0.15 0.18 0.24 rg');
          ops.push(`BT /F1 9.5 Tf ${marginX + 8} ${y.toFixed(2)} Td (${pdfEscape(prefix + line)}) Tj ET`);
          y -= 13;
        });
        y -= 2;
      } else {
        const wrapped = wrapText(block.text, 86);
        ensureSpace(wrapped.length * 13 + 6);
        wrapped.forEach((line) => {
          ops.push('0.15 0.18 0.24 rg');
          ops.push(`BT /F1 9.5 Tf ${marginX} ${y.toFixed(2)} Td (${pdfEscape(line)}) Tj ET`);
          y -= 13;
        });
        y -= 4;
      }
    }
    y -= 8;
  }

  if (ops.length > 0) pages.push(ops.join('\n'));

  // Add footers with page numbers
  const finalizedStreams = pages.map((stream, idx) => {
    const footer = [
      '0.50 0.55 0.62 rg',
      `BT /F1 8.5 Tf ${marginX} 28 Td (Tech Vision - CyclePro ERP User Manual | Offline-First Cycle Showroom Software) Tj ET`,
      `BT /F1 8.5 Tf ${pageWidth - marginX - 55} 28 Td (Page ${idx + 1} of ${pages.length}) Tj ET`,
    ].join('\n');
    return `${stream}\n${footer}`;
  });

  // Assemble PDF objects
  // 1: Catalog, 2: Pages, 3: Font F1 (Helvetica), 4: Font F2 (Helvetica-Bold)
  // Then for each page i: (5 + i*2) = Page, (6 + i*2) = Content stream
  const objects = [];
  const pageRefs = finalizedStreams.map((_, i) => `${5 + i * 2} 0 R`).join(' ');

  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[2] = `<< /Type /Pages /Kids [ ${pageRefs} ] /Count ${finalizedStreams.length} >>`;
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';

  finalizedStreams.forEach((content, i) => {
    const pageObjId = 5 + i * 2;
    const contentObjId = 6 + i * 2;
    const len = Buffer.byteLength(content, 'latin1');
    objects[pageObjId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageWidth} ${pageHeight}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentObjId} 0 R >>`;
    objects[contentObjId] = `<< /Length ${len} >>\nstream\n${content}\nendstream`;
  });

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id += 1) {
    offsets[id] = Buffer.byteLength(pdf, 'latin1');
    pdf += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }

  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length}\n`;
  pdf += '0000000000 65535 f \n';
  for (let id = 1; id < objects.length; id += 1) {
    pdf += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;

  return Buffer.from(pdf, 'latin1');
}

fs.mkdirSync(path.dirname(OUTPUT_PATH), { recursive: true });
const buffer = buildPdfBuffer();
fs.writeFileSync(OUTPUT_PATH, buffer);
console.log(`Generated ${OUTPUT_PATH} (${buffer.length} bytes)`);
