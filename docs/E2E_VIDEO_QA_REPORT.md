# CyclePro ERP — Full E2E Browser & Video QA Report

**Branch:** `dev`  
**Viewport:** `1366x768` (Chromium Headless + `.webm` Video Recording)  
**Browser E2E Result:** **14 / 14 Modules PASSED** (`0` Page Errors, `0` HTTP 5xx Errors)  
**API & E2E Automated QA Suite (`qa_all_18_modules_and_e2e.test.js`):** **48 / 48 PASSED** (`0` Failed)  
**Frontend Production Build (`apps/desktop-ui`):** `npm run build` **EXITED 0** (`2,393` modules)

---

## 1. Root Causes Caught & Fixed During Video E2E Testing

1. **`nodemon` Dev Server Mid-Request Restart Loop (`apps/local-api/nodemon.json`):**
   - **Symptom:** Creating backups (`backups/*.enc`), avatar uploads (`uploads/`), or `vps-backup-state.json` triggered `nodemon` restarts mid-request, causing transient `ERR_NETWORK` ("Cannot reach CyclePro local API") banners.
   - **Fix:** Added `apps/local-api/nodemon.json` watching `src` only and ignoring `backups/*`, `updates/*`, `uploads/*`, `tests/*`, and `vps-backup-state.json`.
2. **`GET /api/sales/estimations/:id` SQL Column Mismatch (`apps/local-api/src/services/sales.service.js`):**
   - **Symptom:** Previewing an estimation triggered `HTTP 500` (`column cu.model_id does not exist`).
   - **Fix:** Updated `getEstimationById` to join `cycle_units cu -> cycle_variants cv -> cycle_models cm -> brands b` and select `cm.name AS model_name` and `COALESCE(b.name, '') AS brand_name`.

---

## 2. Module-by-Module Video E2E Verification Matrix

| Module | Video File | Status | Page / Server Errors | Verified Scope |
|---|---|---|---|---|
| **M01: Auth, Trial & Registration** | `qa-artifacts/videos/01_auth_trial_registration.webm` | **PASS** | 0 / 0 | Wrong password rejection, Free Trial launch, `F5` reload on `/stock` preserved, Email OTP send/verify, `TRIAL_DEMO` -> `REGISTERED` |
| **M02: Header & Single Notification Bell** | `qa-artifacts/videos/02_header_notifications.webm` | **PASS** | 0 / 0 | Single-row header (`46px`), single Notification Bell (`count=1`), language/theme toggle, Mark All Read & Clear All |
| **M03: Dashboard & Quick Actions** | `qa-artifacts/videos/03_dashboard.webm` | **PASS** | 0 / 0 | Date filters (`Today`, `This Month`), first-click navigation on `+ New Bill`, `+ Bulk Cycle Stock`, `+ Receive Udhar` |
| **M04: Masters & Suppliers** | `qa-artifacts/videos/04_masters_suppliers.webm` | **PASS** | 0 / 0 | Brand & Supplier creation and listing |
| **M05: Purchases** | `qa-artifacts/videos/05_purchases.webm` | **PASS** | 0 / 0 | Purchases register and inward screen |
| **M06: Stock, Bulk Add & QR Print** | `qa-artifacts/videos/06_stock_bulk_qr.webm` | **PASS** | 0 / 0 | Empty-row disabled guard, auto-series generation (3 frames), `POST /api/stock/bulk-add` (`201`), Bulk QR Sticker Print modal |
| **M07: POS Billing & QR Scan** | `qa-artifacts/videos/07_pos_billing.webm` | **PASS** | 0 / 0 | QR payload scan (`CP|<SHOP>|<FRAME>`), split Cash + Udhar payment, invoice creation & Print Preview |
| **M08: Sales & Atomic Invoice Edit** | `qa-artifacts/videos/08_sales_edit_invoice.webm` | **PASS** | 0 / 0 | Full atomic invoice edit via `/sales/edit/:id` and return to `/sales` |
| **M09: Estimations Print & Preview** | `qa-artifacts/videos/09_estimations_print_preview.webm` | **PASS** | 0 / 0 | Save Estimation (`F8`), `GET /api/sales/estimations/:id` (`200`), Quotation Preview & A4 Print modal |
| **M10: Customers & 2-Step Udhar Recovery** | `qa-artifacts/videos/10_customers_udhar_recovery.webm` | **PASS** | 0 / 0 | Customers directory & 2-step Udhar recovery modal (`/ledger?tab=payments&receive=1`) |
| **M11: Ledger & Expenses** | `qa-artifacts/videos/11_ledger_expenses.webm` | **PASS** | 0 / 0 | Ledger & Expenses tab rendering |
| **M12: GST & Reports** | `qa-artifacts/videos/12_gst_reports.webm` | **PASS** | 0 / 0 | GST & All-Shop Cycle Overview / Reports rendering |
| **M13: Firms, Staff, Settings & Help** | `qa-artifacts/videos/13_firms_staff_settings.webm` | **PASS** | 0 / 0 | Firms, Staff, Settings, Profile & Help Guide pages |
| **M14: Backup, Drive & Audit Logs** | `qa-artifacts/videos/14_backup_security.webm` | **PASS** | 0 / 0 | AES-256 Backup creation (`201`) & Google Drive email validation |
