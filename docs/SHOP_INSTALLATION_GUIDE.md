# CyclePro ERP by Tech Vision — Windows Shop Installation Guide

This guide covers installing **CyclePro ERP** on a cycle showroom's Windows 10 / Windows 11 (64-bit) PC.

---

## 1. Prerequisites on the Shop PC
1. **Windows 10 / Windows 11 (64-bit)** with 8 GB RAM recommended.
2. **PostgreSQL 16** installed locally on port `5432`:
   - During PostgreSQL installation, set a strong password for user `postgres`.
   - Create an empty database named `cycle_shop_erp` using pgAdmin or `createdb -U postgres cycle_shop_erp`.
3. *(Optional)* Thermal Barcode/QR Sticker Printer (`50mm x 30mm`) and/or A4 Laser Printer.

---

## 2. Installing CyclePro ERP Desktop (`CyclePro-ERP-Setup.exe`)
1. Run `CyclePro-ERP-Setup-1.0.0.exe` (generated in `dist-electron/`).
2. Choose the installation directory (or keep the default) and complete the wizard.
3. Desktop and Start Menu shortcuts for **CyclePro ERP** are created automatically.

---

## 3. First-Launch `.env` Configuration (`%APPDATA%\CyclePro\.env`)
1. Launch **CyclePro ERP** once.
2. On first startup, the app automatically copies the production `.env.example` template to:
   ```
   %APPDATA%\CyclePro\.env
   ```
   *(Usually `C:\Users\<ShopUser>\AppData\Roaming\CyclePro\.env`)*
3. Open `%APPDATA%\CyclePro\.env` in Notepad and configure:
   - `DB_PASSWORD` — your local PostgreSQL `postgres` password
   - `JWT_SECRET` — a strong 64+ character random hex string
   - `BACKUP_ENCRYPTION_KEY` — a strong 32+ byte hex key for AES-256-GCM `.enc` backups
   - *(Optional)* `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS` — for Email OTP delivery
   - *(Optional)* `VPS_API_URL` — Tech Vision Oracle VPS endpoint for automatic encrypted backups
   - *(Optional)* `DEMO_VIDEO_1_URL` .. `DEMO_VIDEO_7_URL` — direct MP4/YouTube/Drive links for the in-app Video Guide
4. Restart **CyclePro ERP**. All SQL migrations in `database/*.sql` run automatically on startup via `autoMigrate.js` — **no manual SQL scripts are needed**.

---

## 4. Activating the Shop License
1. Start with **Start Free Trial (Instant Demo Company)** to explore sample cycles, or go to **License & Plan**.
2. Click **Register Actual Shop / Activate License**, enter shop details, and verify the owner email via 6-digit OTP.
3. Copy your **Shop Code** (`CSM-XXXX`) and send it to Tech Vision Super Admin.
4. Enter the shop-bound license key (`CPRO-XXXX-XXXX-XXXX`) provided by Tech Vision and click **Activate License Key**.

---

## 5. Building the Installer from Source (Developer / Release Machine)
```bash
npm run build:manual   # Generates docs/CyclePro_ERP_User_Manual.pdf
npm run build:win      # Builds manual + desktop-ui + Windows NSIS .exe in dist-electron/
```
