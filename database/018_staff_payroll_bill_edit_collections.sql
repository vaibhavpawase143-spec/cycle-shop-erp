-- Batch 2: Staff Attendance, Payroll & Advances, and Bill Edit/Delete Support

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS monthly_salary NUMERIC(12, 2) NOT NULL DEFAULT 0;

ALTER TABLE cycle_units
  ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) DEFAULT 'PENDING';

ALTER TABLE sales_invoices
  ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) DEFAULT 'PENDING';

ALTER TABLE sales_items
  ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) DEFAULT 'PENDING';

ALTER TABLE warranty_records
  ADD COLUMN IF NOT EXISTS sync_status VARCHAR(20) DEFAULT 'PENDING';

ALTER TABLE payments
  ALTER COLUMN payment_no DROP NOT NULL;

ALTER TABLE ledger_entries
  ALTER COLUMN financial_year SET DEFAULT '2026-27',
  ALTER COLUMN financial_year DROP NOT NULL,
  ALTER COLUMN party_id DROP NOT NULL;

ALTER TABLE accounts
  ALTER COLUMN account_name DROP NOT NULL;

CREATE TABLE IF NOT EXISTS staff_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  attendance_date DATE NOT NULL,
  status VARCHAR(20) NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE')),
  notes TEXT,
  marked_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, user_id, attendance_date)
);

CREATE INDEX IF NOT EXISTS idx_staff_attendance_shop_date
  ON staff_attendance(shop_id, attendance_date DESC);

ALTER TABLE staff_attendance ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_staff_attendance ON staff_attendance;
CREATE POLICY tenant_isolation_staff_attendance ON staff_attendance
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

CREATE TABLE IF NOT EXISTS staff_payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  payment_type VARCHAR(20) NOT NULL CHECK (payment_type IN ('ADVANCE', 'SALARY')),
  amount NUMERIC(12, 2) NOT NULL CHECK (amount > 0),
  payment_mode VARCHAR(20) NOT NULL CHECK (payment_mode IN ('CASH', 'UPI', 'BANK')),
  salary_month VARCHAR(7) NOT NULL,
  payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
  notes TEXT,
  paid_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_staff_payments_shop_month
  ON staff_payments(shop_id, salary_month DESC, created_at DESC);

ALTER TABLE staff_payments ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_staff_payments ON staff_payments;
CREATE POLICY tenant_isolation_staff_payments ON staff_payments
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
