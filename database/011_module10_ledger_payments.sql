-- ============================================================================
-- CyclePro India - Module 10 Migration (Ledger & Payments)
-- Multi-Tenant (RLS via app.current_shop_id), Multi-Firm, Offline-First,
-- Indian Financial Year (1 April - 31 March)
-- ============================================================================

-- 1. Extend accounts (Cash, Bank & UPI Accounts)
ALTER TABLE accounts
    ADD COLUMN IF NOT EXISTS account_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS bank_name VARCHAR(150),
    ADD COLUMN IF NOT EXISTS account_no VARCHAR(60),
    ADD COLUMN IF NOT EXISTS ifsc_code VARCHAR(15),
    ADD COLUMN IF NOT EXISTS upi_id VARCHAR(120),
    ADD COLUMN IF NOT EXISTS is_default BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE accounts
SET account_name = COALESCE(NULLIF(TRIM(account_name), ''), name)
WHERE account_name IS NULL OR TRIM(account_name) = '';

ALTER TABLE accounts
    ALTER COLUMN account_name SET NOT NULL;

ALTER TABLE accounts
    DROP CONSTRAINT IF EXISTS chk_accounts_sync_status;
ALTER TABLE accounts
    ADD CONSTRAINT chk_accounts_sync_status
    CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

-- 2. Extend payments (Receipts, Vendor Payouts, Contra Transfers & Split Payments)
ALTER TABLE payments
    DROP CONSTRAINT IF EXISTS payments_party_type_check;
ALTER TABLE payments
    ADD CONSTRAINT payments_party_type_check
    CHECK (party_type IN ('CUSTOMER', 'SUPPLIER', 'EXPENSE', 'SELF_ACCOUNT'));

ALTER TABLE payments
    ALTER COLUMN amount TYPE NUMERIC(14, 2);

ALTER TABLE payments
    ADD COLUMN IF NOT EXISTS payment_no VARCHAR(80),
    ADD COLUMN IF NOT EXISTS payment_type VARCHAR(30) NOT NULL DEFAULT 'RECEIPT',
    ADD COLUMN IF NOT EXISTS party_id UUID,
    ADD COLUMN IF NOT EXISTS reference_id UUID,
    ADD COLUMN IF NOT EXISTS to_account_id UUID REFERENCES accounts(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS transaction_ref_no VARCHAR(120),
    ADD COLUMN IF NOT EXISTS remarks TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE payments
SET payment_no = COALESCE(NULLIF(payment_no, ''), CASE WHEN party_type = 'SUPPLIER' THEN 'PAY-' ELSE 'REC-' END || TO_CHAR(payment_date, 'YYYYMMDD') || '-' || SUBSTRING(id::text, 1, 6)),
    payment_type = CASE WHEN party_type = 'SUPPLIER' THEN 'PAYMENT' ELSE 'RECEIPT' END,
    party_id = COALESCE(party_id, customer_id, supplier_id),
    reference_id = COALESCE(reference_id, sales_invoice_id, purchase_id),
    transaction_ref_no = COALESCE(transaction_ref_no, reference_number),
    remarks = COALESCE(remarks, notes)
WHERE payment_no IS NULL;

ALTER TABLE payments
    ALTER COLUMN payment_no SET NOT NULL;

ALTER TABLE payments
    DROP CONSTRAINT IF EXISTS chk_payments_type;
ALTER TABLE payments
    ADD CONSTRAINT chk_payments_type
    CHECK (payment_type IN ('RECEIPT', 'PAYMENT', 'EXPENSE', 'CONTRA', 'ADVANCE', 'REFUND'));

ALTER TABLE payments
    DROP CONSTRAINT IF EXISTS chk_payments_sync_status;
ALTER TABLE payments
    ADD CONSTRAINT chk_payments_sync_status
    CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

-- 3. Extend ledger_entries (Double-Entry / Running Balance Statement Engine)
ALTER TABLE ledger_entries
    ALTER COLUMN account_id DROP NOT NULL,
    ALTER COLUMN reference_id DROP NOT NULL,
    ALTER COLUMN debit_amount TYPE NUMERIC(14, 2),
    ALTER COLUMN credit_amount TYPE NUMERIC(14, 2);

ALTER TABLE ledger_entries
    ADD COLUMN IF NOT EXISTS financial_year VARCHAR(15),
    ADD COLUMN IF NOT EXISTS party_type VARCHAR(20) NOT NULL DEFAULT 'ACCOUNT',
    ADD COLUMN IF NOT EXISTS party_id UUID,
    ADD COLUMN IF NOT EXISTS balance_after NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS narration TEXT,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE ledger_entries
SET financial_year = CASE
        WHEN EXTRACT(MONTH FROM entry_date) >= 4
        THEN EXTRACT(YEAR FROM entry_date)::int::text || '-' || LPAD(((EXTRACT(YEAR FROM entry_date)::int + 1) % 100)::text, 2, '0')
        ELSE (EXTRACT(YEAR FROM entry_date)::int - 1)::text || '-' || LPAD((EXTRACT(YEAR FROM entry_date)::int % 100)::text, 2, '0')
    END,
    party_id = COALESCE(party_id, account_id),
    narration = COALESCE(narration, description)
WHERE financial_year IS NULL OR party_id IS NULL;

ALTER TABLE ledger_entries
    ALTER COLUMN financial_year SET NOT NULL,
    ALTER COLUMN party_id SET NOT NULL;

ALTER TABLE ledger_entries
    DROP CONSTRAINT IF EXISTS chk_ledger_party_type;
ALTER TABLE ledger_entries
    ADD CONSTRAINT chk_ledger_party_type
    CHECK (party_type IN ('CUSTOMER', 'SUPPLIER', 'ACCOUNT'));

ALTER TABLE ledger_entries
    DROP CONSTRAINT IF EXISTS chk_ledger_sync_status;
ALTER TABLE ledger_entries
    ADD CONSTRAINT chk_ledger_sync_status
    CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

-- 4. Create expense_categories table
CREATE TABLE IF NOT EXISTS expense_categories (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    category_name VARCHAR(120) NOT NULL,
    is_default BOOLEAN NOT NULL DEFAULT FALSE,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING'
        CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED')),
    UNIQUE (shop_id, category_name)
);

-- Seed 8 default expense categories for all existing shops
INSERT INTO expense_categories (shop_id, category_name, is_default, is_active, sync_status)
SELECT s.id, cat.category_name, TRUE, TRUE, 'SYNCED'
FROM shops s
CROSS JOIN (
    VALUES
        ('Shop Rent'),
        ('Electricity Bill'),
        ('Staff Salary & Tea/Snacks'),
        ('Transport & Hamali'),
        ('Cycle Fitting & Puncture/Tools'),
        ('Marketing & Printing'),
        ('Telephone & Internet'),
        ('Miscellaneous')
) AS cat(category_name)
ON CONFLICT (shop_id, category_name) DO NOTHING;

-- 5. Extend expenses (Daily & Recurring Expenses with GST)
ALTER TABLE expenses
    ALTER COLUMN amount TYPE NUMERIC(14, 2);

ALTER TABLE expenses
    ADD COLUMN IF NOT EXISTS category_id UUID REFERENCES expense_categories(id) ON DELETE SET NULL,
    ADD COLUMN IF NOT EXISTS gst_applicable BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS gst_amount NUMERIC(14, 2) NOT NULL DEFAULT 0.00,
    ADD COLUMN IF NOT EXISTS total_amount NUMERIC(14, 2),
    ADD COLUMN IF NOT EXISTS vendor_gstin VARCHAR(15),
    ADD COLUMN IF NOT EXISTS invoice_ref VARCHAR(100),
    ADD COLUMN IF NOT EXISTS is_recurring BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS recurrence_rule VARCHAR(20),
    ADD COLUMN IF NOT EXISTS next_due_date DATE,
    ADD COLUMN IF NOT EXISTS remarks TEXT,
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) NOT NULL DEFAULT 'PENDING';

UPDATE expenses
SET total_amount = COALESCE(total_amount, amount + gst_amount),
    remarks = COALESCE(remarks, description)
WHERE total_amount IS NULL;

ALTER TABLE expenses
    ALTER COLUMN total_amount SET NOT NULL;

ALTER TABLE expenses
    DROP CONSTRAINT IF EXISTS chk_expenses_recurrence;
ALTER TABLE expenses
    ADD CONSTRAINT chk_expenses_recurrence
    CHECK (recurrence_rule IS NULL OR recurrence_rule IN ('MONTHLY', 'QUARTERLY', 'YEARLY'));

ALTER TABLE expenses
    DROP CONSTRAINT IF EXISTS chk_expenses_sync_status;
ALTER TABLE expenses
    ADD CONSTRAINT chk_expenses_sync_status
    CHECK (sync_status IN ('PENDING', 'SYNCED', 'FAILED'));

-- 6. Performance Indexes (all starting with shop_id)
CREATE INDEX IF NOT EXISTS idx_accounts_shop_active_type
    ON accounts (shop_id, is_active, account_type);

CREATE INDEX IF NOT EXISTS idx_payments_shop_date_desc
    ON payments (shop_id, payment_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_payments_shop_party
    ON payments (shop_id, party_type, party_id, payment_date DESC);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_shop_party_date
    ON ledger_entries (shop_id, party_type, party_id, entry_date, created_at);

CREATE INDEX IF NOT EXISTS idx_ledger_entries_shop_fy
    ON ledger_entries (shop_id, financial_year, entry_date DESC);

CREATE INDEX IF NOT EXISTS idx_expense_categories_shop_active
    ON expense_categories (shop_id, is_active, category_name);

CREATE INDEX IF NOT EXISTS idx_expenses_shop_date_desc
    ON expenses (shop_id, expense_date DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_expenses_shop_recurring_due
    ON expenses (shop_id, next_due_date)
    WHERE is_recurring = TRUE AND is_active = TRUE;

-- 7. Row-Level Security (RLS) on all 5 tables
ALTER TABLE accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE expense_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_accounts ON accounts;
CREATE POLICY rls_accounts ON accounts
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_payments ON payments;
CREATE POLICY rls_payments ON payments
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_ledger_entries ON ledger_entries;
CREATE POLICY rls_ledger_entries ON ledger_entries
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_expense_categories ON expense_categories;
CREATE POLICY rls_expense_categories ON expense_categories
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_expenses ON expenses;
CREATE POLICY rls_expenses ON expenses
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
