# CyclePro India — Team Collaboration & Workflow Guide

This guide defines the Git branching model, local development workflow, and coordination rules for the 3-developer team working on **CyclePro India** (`cycle-shop-erp`).

---

## 1. Branching Strategy

- **`main`**: Production-ready releases only. Protected — never commit directly.
- **`dev`**: Integration branch for completed modules. All feature/developer branches merge into `dev` via Pull Request.
- **Developer / Feature Branches** (e.g., `vaibhav`, `feat/<module>`):
  - Always branch off the latest `dev`:
    ```bash
    git checkout dev
    git pull origin dev
    git checkout -b <your-branch>
    ```
  - Keep your branch up to date with `dev` regularly (`git merge dev` or `git rebase dev`) before opening a PR.

---

## 2. Local Environment Setup

### Database (PostgreSQL 16/17)
1. Create the local database:
   ```sql
   CREATE DATABASE cycle_shop_erp;
   ```
2. Apply the initial schema and seed data:
   ```bash
   psql -U postgres -d cycle_shop_erp -f database/001_init_schema.sql
   psql -U postgres -d cycle_shop_erp -f database/seed.sql
   ```

### Local API (`apps/local-api`)
1. Copy `.env.example` to `.env` and set your `DB_PASSWORD` and `JWT_SECRET`.
2. Install dependencies and start in dev mode on port `5000`:
   ```bash
   cd apps/local-api
   npm install
   npm run dev
   ```
3. Verify health check: `GET http://localhost:5000/health`.

### Desktop UI (`apps/desktop-ui`)
1. Install dependencies and start Vite dev server on port `5173`:
   ```bash
   cd apps/desktop-ui
   npm install
   npm run dev
   ```

---

## 3. Coding & Database Checklist (Before Every PR)

Refer to [PROJECT_RULES.md](../PROJECT_RULES.md) for all strict architectural rules. Before pushing or opening a PR to `dev`:
- [ ] **No spare parts**: Only complete bicycles & E-Cycles (`unit_uqc = 'PCS'`).
- [ ] **RLS enforced**: Every tenant query/mutation runs inside `withShopRls(shopId, ...)` (`SET LOCAL app.current_shop_id`).
- [ ] **Multi-firm**: Transactional tables (`sales_invoices`, `purchases`, `payments`, `ledger_entries`, `expenses`) include `firm_id`.
- [ ] **POS locking**: Cycle unit sales use `SELECT ... FROM cycle_units WHERE id = $1 FOR UPDATE` inside an ACID transaction.
- [ ] **Offline-first sync**: Local writes enqueue a `PENDING` record in `sync_queue` using UUIDs.
- [ ] **No secrets committed**: Never commit `.env` or credentials.
