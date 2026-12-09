# CyclePro ERP — Production Release Checklist (Windows Desktop `.exe`)

## 1. Pre-Release Security & Secrets
- [ ] Copy `apps/local-api/.env.example` to `apps/local-api/.env` (or `%APPDATA%/CyclePro ERP/.env` for packaged installs).
- [ ] Generate a strong 64-byte `JWT_SECRET` (used for tenant JWTs, Super Admin JWTs, and HMAC-SHA256 offline license signatures).
- [ ] Generate a dedicated 32-byte hex `BACKUP_ENCRYPTION_KEY` for AES-256-GCM encrypted `.cpbak` backups.
- [ ] Set a strong `DB_PASSWORD` for PostgreSQL (`cycle_shop_erp`).
- [ ] Configure Google Cloud OAuth2 (`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`) with `drive.file` scope for cloud backup sync.
- [ ] Rotate the default seeded Super Admin password (`admin@cyclepro.in` / `9000000000`) immediately after first production DB initialization.
- [ ] Verify `.env` and `apps/local-api/backups/` are excluded by `.gitignore` and `electron-builder` `files` filters.

## 2. Database Migrations (PostgreSQL 15+)
Apply all SQL migrations in strict order against `cycle_shop_erp`:
1. `database/001_init_schema.sql`
2. `database/002_module1_auth_onboarding.sql`
3. `database/003_module18_firm_management.sql`
4. `database/004_module2_staff_roles.sql`
5. `database/005_module4_masters.sql`
6. `database/006_module3_dashboard.sql`
7. `database/007_module7_stock.sql`
8. `database/008_module5_suppliers.sql`
9. `database/006_module6_purchases.sql`
10. `database/009_module8_customers.sql`
11. `database/010_module9_sales.sql`
12. `database/010_module12_reports.sql`
13. `database/011_module10_ledger_payments.sql`
14. `database/011_module13_backup_security.sql`
15. `database/012_module11_gst_accounting.sql`
16. `database/012_module13_gdrive_auto_exit.sql`
17. `database/013_module15_offline_sync.sql`
18. `database/014_module14_settings.sql`
19. `database/014_module17_licenses.sql`
20. `database/015_module16_super_admin.sql`
21. `database/016_module16_17_license_flow_fix.sql`

- [ ] Confirm PostgreSQL Row-Level Security (`app.current_shop_id`) is active on all tenant tables.
- [ ] Confirm `audit_logs` and `super_admin_audit_logs` append-only triggers reject `UPDATE` and `DELETE`.

## 3. Build & Package Windows `.exe` Installer
1. Install root Electron build tooling (one-time):
   ```powershell
   npm install
   ```
2. Install workspace dependencies:
   ```powershell
   npm --prefix apps/local-api install --omit=dev
   npm --prefix apps/desktop-ui install
   ```
3. Build frontend & package Windows NSIS `.exe` installer:
   ```powershell
   npm run build:win
   ```
   Output installer will be generated in `dist-electron/CyclePro ERP Setup 1.0.0.exe`.

## 4. Post-Build Smoke Test Checklist
- [ ] Launch installed `CyclePro ERP` desktop app and verify `/health` returns `{ status: "ok", db: "connected" }`.
- [ ] Verify Shop Owner login, 7-day trial / license status, and that `/license` shows only Shop Code + Admin contact (no sample keys).
- [ ] Verify Super Admin login at `/super-admin/login`, generate a shop-bound `CPRO-...` key, and activate it on `/license`.
- [ ] Verify POS Billing (`F2`), Purchase (`F4`), Frame No. tracking (`PCS` only, zero spare parts), GST Reports, and Offline Sync pill.
- [ ] Verify Safe Exit & Backup creates an AES-256 encrypted `.cpbak` file and updates `backup_logs`.
