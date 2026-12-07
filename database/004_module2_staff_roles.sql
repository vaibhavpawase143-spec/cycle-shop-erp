-- ============================================================================
-- CyclePro India - Module 2 Migration (User, Role & Staff Management)
-- ============================================================================

-- 1. Extend users with staff profile fields
ALTER TABLE users
    ADD COLUMN IF NOT EXISTS designation VARCHAR(100),
    ADD COLUMN IF NOT EXISTS joining_date DATE DEFAULT CURRENT_DATE,
    ADD COLUMN IF NOT EXISTS base_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS emergency_contact VARCHAR(30),
    ADD COLUMN IF NOT EXISTS address TEXT;

-- 2. Extend roles with shop_id (nullable for system defaults), is_system, and permissions_json
ALTER TABLE roles
    ADD COLUMN IF NOT EXISTS shop_id UUID REFERENCES shops(id) ON DELETE CASCADE,
    ADD COLUMN IF NOT EXISTS is_system BOOLEAN NOT NULL DEFAULT FALSE,
    ADD COLUMN IF NOT EXISTS permissions_json JSONB NOT NULL DEFAULT '{}'::jsonb;

-- 3. Extend user_devices with active session tracking for Force Logout
ALTER TABLE user_devices
    ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE,
    ADD COLUMN IF NOT EXISTS logged_out_at TIMESTAMPTZ;

-- 4. Seed / Upsert 5 default roles with granular permissions_json
--    Non-owners have profit, landing_cost, backup, audit_logs, settings hidden (false)
INSERT INTO roles (name, description, is_system, permissions, permissions_json)
VALUES
    (
        'OWNER',
        'Full access across all shops, firms, profit, cost, and settings',
        TRUE,
        '{"all": true}'::jsonb,
        '{
          "pos": {"view": true, "create": true, "edit": true, "delete": true},
          "inventory": {"view": true, "create": true, "edit": true, "delete": true},
          "purchases": {"view": true, "create": true, "edit": true, "delete": true},
          "customers": {"view": true, "create": true, "edit": true, "delete": true},
          "accounting": {"view": true, "create": true, "edit": true, "delete": true},
          "staff": {"view": true, "create": true, "edit": true, "delete": true},
          "reports": {"view": true, "profit": true, "landing_cost": true},
          "system": {"backup": true, "audit_logs": true, "settings": true}
        }'::jsonb
    ),
    (
        'MANAGER',
        'Store operations, staff attendance, purchases, and POS',
        TRUE,
        '{"manager": true}'::jsonb,
        '{
          "pos": {"view": true, "create": true, "edit": true, "delete": false},
          "inventory": {"view": true, "create": true, "edit": true, "delete": false},
          "purchases": {"view": true, "create": true, "edit": true, "delete": false},
          "customers": {"view": true, "create": true, "edit": true, "delete": false},
          "accounting": {"view": true, "create": true, "edit": false, "delete": false},
          "staff": {"view": true, "create": true, "edit": true, "delete": false},
          "reports": {"view": true, "profit": false, "landing_cost": false},
          "system": {"backup": false, "audit_logs": false, "settings": false}
        }'::jsonb
    ),
    (
        'CASHIER',
        'POS billing, customer creation, and payments',
        TRUE,
        '{"pos": true}'::jsonb,
        '{
          "pos": {"view": true, "create": true, "edit": false, "delete": false},
          "inventory": {"view": true, "create": false, "edit": false, "delete": false},
          "purchases": {"view": false, "create": false, "edit": false, "delete": false},
          "customers": {"view": true, "create": true, "edit": true, "delete": false},
          "accounting": {"view": false, "create": false, "edit": false, "delete": false},
          "staff": {"view": false, "create": false, "edit": false, "delete": false},
          "reports": {"view": false, "profit": false, "landing_cost": false},
          "system": {"backup": false, "audit_logs": false, "settings": false}
        }'::jsonb
    ),
    (
        'ACCOUNTANT',
        'Accounting, GST reports, expenses, and supplier/customer ledgers',
        TRUE,
        '{"accounting": true}'::jsonb,
        '{
          "pos": {"view": true, "create": false, "edit": false, "delete": false},
          "inventory": {"view": true, "create": false, "edit": false, "delete": false},
          "purchases": {"view": true, "create": true, "edit": true, "delete": false},
          "customers": {"view": true, "create": false, "edit": false, "delete": false},
          "accounting": {"view": true, "create": true, "edit": true, "delete": false},
          "staff": {"view": true, "create": false, "edit": false, "delete": false},
          "reports": {"view": true, "profit": false, "landing_cost": false},
          "system": {"backup": false, "audit_logs": false, "settings": false}
        }'::jsonb
    ),
    (
        'STOCK_KEEPER',
        'Cycle unit receiving, frame/battery serial entry, and stock verification',
        TRUE,
        '{"inventory": true}'::jsonb,
        '{
          "pos": {"view": false, "create": false, "edit": false, "delete": false},
          "inventory": {"view": true, "create": true, "edit": true, "delete": false},
          "purchases": {"view": true, "create": true, "edit": false, "delete": false},
          "customers": {"view": false, "create": false, "edit": false, "delete": false},
          "accounting": {"view": false, "create": false, "edit": false, "delete": false},
          "staff": {"view": false, "create": false, "edit": false, "delete": false},
          "reports": {"view": false, "profit": false, "landing_cost": false},
          "system": {"backup": false, "audit_logs": false, "settings": false}
        }'::jsonb
    )
ON CONFLICT (name) DO UPDATE
SET is_system = TRUE,
    permissions_json = COALESCE(NULLIF(roles.permissions_json, '{}'::jsonb), EXCLUDED.permissions_json);

-- 5. Staff Attendance
CREATE TABLE IF NOT EXISTS staff_attendance (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    attendance_date DATE NOT NULL DEFAULT CURRENT_DATE,
    status VARCHAR(20) NOT NULL CHECK (status IN ('PRESENT', 'ABSENT', 'HALF_DAY', 'LATE')),
    check_in_at TIMESTAMPTZ,
    check_out_at TIMESTAMPTZ,
    marked_by UUID REFERENCES users(id) ON DELETE SET NULL,
    notes TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, user_id, attendance_date)
);

-- 6. Staff Leaves
CREATE TABLE IF NOT EXISTS staff_leaves (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    leave_type VARCHAR(30) NOT NULL DEFAULT 'CASUAL' CHECK (leave_type IN ('CASUAL', 'SICK', 'EARNED', 'UNPAID')),
    from_date DATE NOT NULL,
    to_date DATE NOT NULL,
    reason TEXT NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    reviewed_by UUID REFERENCES users(id) ON DELETE SET NULL,
    reviewed_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Staff Salaries (Multi-firm: includes firm_id for expense/ledger posting)
CREATE TABLE IF NOT EXISTS staff_salaries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    firm_id UUID NOT NULL REFERENCES firms(id) ON DELETE RESTRICT,
    user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    salary_month VARCHAR(7) NOT NULL, -- YYYY-MM
    base_salary NUMERIC(12, 2) NOT NULL DEFAULT 0,
    advance_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
    deductions NUMERIC(12, 2) NOT NULL DEFAULT 0,
    net_payable NUMERIC(12, 2) GENERATED ALWAYS AS (base_salary - advance_amount - deductions) STORED,
    payment_mode VARCHAR(20) NOT NULL DEFAULT 'CASH' CHECK (payment_mode IN ('CASH', 'UPI', 'BANK_TRANSFER')),
    payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
    expense_id UUID REFERENCES expenses(id) ON DELETE SET NULL,
    notes TEXT,
    paid_by UUID REFERENCES users(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (shop_id, user_id, salary_month)
);

-- 8. Ownership Transfers
CREATE TABLE IF NOT EXISTS ownership_transfers (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
    from_owner_id UUID NOT NULL REFERENCES owners(id) ON DELETE RESTRICT,
    to_mobile VARCHAR(20) NOT NULL,
    to_name VARCHAR(150) NOT NULL,
    status VARCHAR(20) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED')),
    requested_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_staff_attendance_shop_date ON staff_attendance (shop_id, attendance_date);
CREATE INDEX IF NOT EXISTS idx_staff_leaves_shop_status ON staff_leaves (shop_id, status);
CREATE INDEX IF NOT EXISTS idx_staff_salaries_shop_month ON staff_salaries (shop_id, salary_month);
CREATE INDEX IF NOT EXISTS idx_ownership_transfers_shop ON ownership_transfers (shop_id, status);

-- RLS Policies
ALTER TABLE staff_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_leaves ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_salaries ENABLE ROW LEVEL SECURITY;
ALTER TABLE ownership_transfers ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS rls_staff_attendance ON staff_attendance;
CREATE POLICY rls_staff_attendance ON staff_attendance
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_staff_leaves ON staff_leaves;
CREATE POLICY rls_staff_leaves ON staff_leaves
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_staff_salaries ON staff_salaries;
CREATE POLICY rls_staff_salaries ON staff_salaries
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS rls_ownership_transfers ON ownership_transfers;
CREATE POLICY rls_ownership_transfers ON ownership_transfers
    USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
    WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
