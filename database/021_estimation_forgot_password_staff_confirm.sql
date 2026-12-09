-- Batch 4: Owner Email/Mobile Update, Forgot Password OTP, Estimations, and Staff Dual Confirmation

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS email VARCHAR(150);

ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS owner_email VARCHAR(150);

-- Update primary Shop Owner (Patil Cycle Hub) with mobile 7666084107 and email vaibhavpawase143@gmail.com
UPDATE owners
SET phone = '7666084107',
    email = 'vaibhavpawase143@gmail.com',
    updated_at = NOW()
WHERE phone = '9876543210';

UPDATE users
SET phone = '7666084107',
    username = '7666084107',
    email = 'vaibhavpawase143@gmail.com',
    updated_at = NOW()
WHERE phone = '9876543210';

UPDATE shops
SET phone = '7666084107',
    email = COALESCE(email, 'vaibhavpawase143@gmail.com'),
    owner_email = 'vaibhavpawase143@gmail.com',
    updated_at = NOW()
WHERE phone = '9876543210' OR code = 'CSM-IND-000002';

CREATE TABLE IF NOT EXISTS password_reset_tokens (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email_or_mobile VARCHAR(150) NOT NULL,
  otp_code VARCHAR(10) NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_password_reset_tokens_lookup
  ON password_reset_tokens(email_or_mobile, used, expires_at DESC);

CREATE TABLE IF NOT EXISTS estimations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  firm_id UUID REFERENCES firms(id) ON DELETE SET NULL,
  estimate_no VARCHAR(40) NOT NULL,
  customer_id UUID REFERENCES customers(id) ON DELETE SET NULL,
  customer_name VARCHAR(120) NOT NULL DEFAULT 'Walk-in Customer',
  customer_mobile VARCHAR(20),
  estimate_date DATE NOT NULL DEFAULT CURRENT_DATE,
  valid_until DATE,
  subtotal NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  tax_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  grand_total NUMERIC(12, 2) NOT NULL DEFAULT 0,
  notes TEXT,
  status VARCHAR(20) NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CONVERTED', 'EXPIRED')),
  converted_invoice_id UUID REFERENCES sales_invoices(id) ON DELETE SET NULL,
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, estimate_no)
);

CREATE TABLE IF NOT EXISTS estimation_items (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  estimation_id UUID NOT NULL REFERENCES estimations(id) ON DELETE CASCADE,
  model_id UUID REFERENCES cycle_models(id) ON DELETE SET NULL,
  unit_id UUID REFERENCES cycle_units(id) ON DELETE SET NULL,
  description VARCHAR(200) NOT NULL,
  hsn_code VARCHAR(20) DEFAULT '87120010',
  frame_number VARCHAR(100),
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price NUMERIC(12, 2) NOT NULL DEFAULT 0,
  discount NUMERIC(12, 2) NOT NULL DEFAULT 0,
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 5,
  line_total NUMERIC(12, 2) NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_estimations_shop_created
  ON estimations(shop_id, created_at DESC);

ALTER TABLE estimations ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_estimations ON estimations;
CREATE POLICY tenant_isolation_estimations ON estimations
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

ALTER TABLE estimation_items ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_estimation_items ON estimation_items;
CREATE POLICY tenant_isolation_estimation_items ON estimation_items
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
