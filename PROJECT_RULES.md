# CyclePro India — Project & Architectural Rules

This document defines the mandatory architectural, database, and business rules for **CyclePro India** (`cycle-shop-erp`). All developers must follow these rules across every app and package.

---

## 1. Technology Stack & Monorepo Layout

| Layer | Technology | Directory |
| --- | --- | --- |
| Desktop UI | React + Vite + Tailwind CSS | `apps/desktop-ui` |
| Desktop Shell | Electron | `apps/electron-shell` |
| Local API (Offline-First) | Node.js + Express | `apps/local-api` |
| Cloud API (Sync & Admin) | Node.js + Express | `apps/cloud-api` |
| Shared Types & Constants | Shared JS/TS utilities & schemas | `packages/shared` |
| Database | PostgreSQL (Local & Cloud) | `database` |

---

## 2. Product Scope (Strict)

- **Complete Bicycles & E-Cycles ONLY**: All inventory and billing items must use `unit_uqc = 'PCS'`.
- **Strictly NO spare parts inventory**: Do not add tables, SKUs, or workflows for loose spare parts, tubes, tires, or accessories-only inventory. Fitting/Lock/Bell costs are only captured as landed-cost components on a complete cycle unit.

---

## 3. Multi-Tenant & Multi-Firm Architecture

- **Tenant Isolation (Shop-level RLS)**:
  - Every tenant-scoped table has a `shop_id` (`UUID`).
  - Isolation is enforced at the database layer via PostgreSQL Row-Level Security (RLS).
  - Every authenticated request/transaction must execute `SET LOCAL app.current_shop_id = '<shop_uuid>'` inside an active transaction before querying or mutating tenant data.
- **Multi-Firm Support**:
  - An owner can manage multiple legal entities (GSTINs / firms) via `firms` and map them to shops via `shop_firm_map`.
  - All transactional tables — `sales_invoices`, `purchases`, `payments`, `ledger_entries`, and `expenses` — **must** include `firm_id`.

---

## 4. Cycle Unit Tracking & Landed Cost

- Every physical bicycle/E-Cycle is tracked individually in `cycle_units`.
- **Unique Frame Number**: `frame_number` must be unique per `shop_id` (`UNIQUE (shop_id, frame_number)`).
- **E-Cycle Serials**: Optional serial fields (`battery_no`, `charger_no`, `motor_no`) are stored on `cycle_units` for electric cycles.
- **Auto-Calculated `landing_cost`**:
  - `landing_cost` is automatically calculated as:
    `purchase_price + gst_amount + transport_cost + fitting_cost + lock_bell_cost`
  - Implemented via a PostgreSQL `GENERATED ALWAYS AS (...) STORED` column (or enforced consistently on write) so margin and valuation reports are always accurate.

---

## 5. POS Concurrency & Double-Sell Prevention

- Selling a cycle unit **must** run inside an ACID database transaction (`BEGIN ... COMMIT`).
- Before marking a unit as `SOLD`, lock the row with:
  ```sql
  SELECT id, status, shop_id FROM cycle_units WHERE id = $1 FOR UPDATE;
  ```
- Verify `status = 'AVAILABLE'` before inserting into `sales_items` and updating `cycle_units.status = 'SOLD'`. Never rely on client-side or non-locking checks.

---

## 6. Offline-First Sync Rules

- **UUID Primary Keys**: All synced tables use `UUID` primary keys generated at the point of creation so offline records never collide across nodes.
- **Sync Queue**: Every local write (create/update/delete) within a transaction must also insert a `PENDING` record into `sync_queue` with `entity_type`, `entity_id`, `operation`, and `payload` (JSONB).
- **Idempotent Cloud Sync**: Cloud ingestion must be idempotent using `INSERT ... ON CONFLICT (id) DO UPDATE` so retries never create duplicate records.

---

## 7. Indian GST, Supplier & Transport Compliance

- **GST Modes**: Support `REGULAR`, `COMPOSITION`, and `NON_GST` at the firm level (`firms.gst_registration_type`).
- **Default HSN**: Default HSN code for bicycles & E-Cycles is `87120010`.
- **Supplier State Branches**: Support parent-child supplier hierarchies via `parent_supplier_id` and `branch_name` on `suppliers`.
- **Purchase Credit & Delivery**: Track `credit_days`, `due_date`, and `shipped_to_address` on `purchases`.
- **Transport / GCN Details**: `transport_details` must capture `gr_rr_date`, `order_id`, `origin_city`, `destination_city`, `transit_risk`, and `dimensions_lbh` (in addition to carrier/LR/vehicle details).
