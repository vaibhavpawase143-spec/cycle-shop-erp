# CyclePro ERP — Comprehensive UI & Security QA Test Cases (Modules 1–18)

| ID | Module | Type | Test Case | Test Input / Precondition | Expected Result |
| --- | --- | --- | --- | --- | --- |
| TC-M01-P1 | M1 Auth & Onboarding | Positive | Shop Owner Login | Mobile `9876543210`, Password `password123` | Authenticates, issues JWT, redirects to `/dashboard` |
| TC-M01-N1 | M1 Auth & Onboarding | Negative | Invalid Login Credentials | Mobile `9876543210`, Password `WrongPass!` | HTTP 401 error banner displayed; no token stored |
| TC-M02-P1 | M2 Staff & RBAC | Positive | Staff List & Role View | Owner opens `/staff` | Displays staff users and role permissions |
| TC-M02-N1 | M2 Staff & RBAC | Negative | Cashier Cost/Security Restriction | Log in as Cashier/Staff (`role !== OWNER`) | Profit/landing-cost masked; `/security` & `/super-admin` blocked |
| TC-M03-P1 | M3 Dashboard | Positive | Owner KPI & Charts Load | Owner opens `/dashboard` | Loads Sales, Stock Valuation, Profit KPIs & charts |
| TC-M03-N1 | M3 Dashboard | Negative | Staff Profit Masking on Dashboard | Cashier opens `/dashboard` | `estimated_profit` & `landing_cost_valuation` omitted/masked |
| TC-M04-P1 | M4 Masters | Positive | Add Master Cycle in `PCS` | Brand/Model/Variant in unit `PCS` | Saved cleanly; `PCS` enforced (zero spare parts) |
| TC-M04-N1 | M4 Masters | Negative | Invalid / Empty Master Submission | Submit Master form with blank model name | Validation error shown; record not created |
| TC-M05-P1 | M5 Suppliers | Positive | Create Supplier & MSME Flag | Supplier name, mobile, GSTIN, MSME status | Supplier created and listed in `/suppliers` |
| TC-M05-N1 | M5 Suppliers | Negative | Duplicate / Invalid GSTIN Format | Enter malformed GSTIN | Rejected with validation error |
| TC-M06-P1 | M6 Purchases | Positive | Record Purchase with Frame Numbers | Select supplier, variant, qty, unique frame numbers | Purchase saved; `cycle_units` created as `AVAILABLE` |
| TC-M06-N1 | M6 Purchases | Negative | Short-Received Qty Mismatch / Neg Amount | Negative amount or mismatched frame count | Rejected with clear validation error |
| TC-M07-P1 | M7 Stock & Frame No. | Positive | Search Stock by Frame Number | Enter existing frame number in `/stock` | Displays unit status, variant, firm & history |
| TC-M07-N1 | M7 Stock & Frame No. | Negative | Duplicate Frame Number Entry | Attempt to add already-existing `frame_number` | Rejected with duplicate conflict error |
| TC-M08-P1 | M8 Customers & Udhar | Positive | Customer Ledger & Udhar Tracking | Select customer on `/customers` | Shows outstanding balance, purchases & receipts |
| TC-M08-N1 | M8 Customers & Udhar | Negative | Over-Limit Refund / Invalid Advance | Refund more than available advance balance | Rejected with insufficient balance error |
| TC-M09-P1 | M9 Sales POS & Print | Positive | Retail POS Split Payment + A4/80mm Print | Select `AVAILABLE` frame, Cash+UPI/Udhar split | Invoice created, frame marked `SOLD`, A4/80mm preview loads |
| TC-M09-N1 | M9 Sales POS & Print | Negative | Double-Sell Already `SOLD` Frame | Attempt to bill an already `SOLD` frame number | Blocked with conflict error; no duplicate sale |
| TC-M09-N2 | M9 Sales POS & Print | Negative | Over-Limit / Negative Discount | Enter negative or >100% discount in POS | Rejected by validation |
| TC-M10-P1 | M10 Ledger & Expenses | Positive | Verify Auto-Posted Ledger & Day Book | Open `/ledger` after POS bill & purchase | Cash/Bank/Party ledger & Day Book reflect entries |
| TC-M10-N1 | M10 Ledger & Expenses | Negative | Zero / Negative Expense Entry | Submit expense with amount `<= 0` | Validation error prevents posting |
| TC-M11-P1 | M11 GST Accounting | Positive | GSTR-1 / GSTR-3B Summary Load | Open `/gst` and inspect GSTR-1 / 3B tabs | Displays outward taxable value, CGST/SGST & ITC |
| TC-M11-N1 | M11 GST Accounting | Negative | Staff P&L Profit Restriction | Non-owner views P&L tab on `/gst` | `profit_restricted: true`, net profit masked |
| TC-M12-P1 | M12 Reports & Builder | Positive | Standard Reports & Custom Query Builder | Run Sales/Stock report & Custom Builder on `/reports` | Returns aggregated rows without errors |
| TC-M12-N1 | M12 Reports & Builder | Negative | Unallowlisted Table/Column in Custom Builder | Tamper/request disallowed table | Rejected with HTTP 400 allowlist guard |
| TC-M13-P1 | M13 Backup & Security | Positive | AES-256 Encrypted Backup & Audit Logs | Click Backup Now & inspect Audit Logs on `/security` | `.cpbak` created (`AES-256-GCM`), audit log visible |
| TC-M13-N1 | M13 Backup & Security | Negative | Tamper-Proof Audit Log Protection | Attempt `UPDATE`/`DELETE` on `audit_logs` | PostgreSQL trigger raises append-only exception |
| TC-M14-P1 | M14 Settings | Positive | Update Regional / Invoice Settings | Open `/settings` and save preference | Persists and updates UI context |
| TC-M14-N1 | M14 Settings | Negative | Unauthorized Settings Mutation | Non-owner without `manage_settings` saves | Rejected with HTTP 403 |
| TC-M15-P1 | M15 Offline Sync | Positive | Header Sync Pill & Manual Sync Now | Click `Sync Now` in header or `/sync` | Sync run completes; pending count drops to `0` |
| TC-M15-N1 | M15 Offline Sync | Negative | Idempotency Duplicate Prevention | Replay same `idempotency_key` | Deduplicated without duplicate queue row |
| TC-M16-P1 | M16 Super Admin | Positive | Generate Bound Key & Review Approvals | Login `/super-admin/login`, generate `CPRO-...` key | Key created (`AVAILABLE`); zero tenant bills visible |
| TC-M16-N1 | M16 Super Admin | Negative | Zero-Privacy & Tenant Isolation | Attempt tenant token on `/api/super-admin/*` | Rejected with HTTP 403 |
| TC-M17-P1 | M17 License & Expiry | Positive | Activate Shop-Bound License Key | Paste generated `CPRO-...` key on `/license` | Plan activates, HMAC verified, `ACTIVE` status |
| TC-M17-N1 | M17 License & Expiry | Negative | Expired License Read-Only Guard | When license is `EXPIRED_READ_ONLY` | Banner shown; `POST`/`PUT`/`DELETE` blocked (HTTP 402), `GET` works |
| TC-M18-P1 | M18 Multi-Firm | Positive | Switch Active Firm in Header | Select another firm in AppShell firm switcher | Active firm updates in JWT and reloads data |
| TC-M18-N1 | M18 Multi-Firm | Negative | Unauthorized Firm Switch | Switch to a `firm_id` not mapped to shop | Rejected with HTTP 403 |
