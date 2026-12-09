-- Batch 1: Cycle Variants, HSN Code, E-Cycle Part Replacements (Battery/Motor/Charger), and Shop/Firm PAN & Aadhar KYC

ALTER TABLE cycle_models
  ADD COLUMN IF NOT EXISTS variant_size VARCHAR(30),
  ADD COLUMN IF NOT EXISTS variant_color VARCHAR(50),
  ADD COLUMN IF NOT EXISTS gear_type VARCHAR(40),
  ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20) DEFAULT '87120010';

ALTER TABLE cycle_units
  ADD COLUMN IF NOT EXISTS hsn_code VARCHAR(20) DEFAULT '87120010',
  ADD COLUMN IF NOT EXISTS battery_serial VARCHAR(100),
  ADD COLUMN IF NOT EXISTS motor_serial VARCHAR(100),
  ADD COLUMN IF NOT EXISTS charger_serial VARCHAR(100);

UPDATE cycle_units
SET battery_serial = COALESCE(battery_serial, battery_no),
    motor_serial   = COALESCE(motor_serial, motor_no),
    charger_serial = COALESCE(charger_serial, charger_no)
WHERE battery_no IS NOT NULL OR motor_no IS NOT NULL OR charger_no IS NOT NULL;

CREATE TABLE IF NOT EXISTS ecycle_part_replacements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  cycle_unit_id UUID NOT NULL REFERENCES cycle_units(id) ON DELETE CASCADE,
  part_type VARCHAR(20) NOT NULL CHECK (part_type IN ('BATTERY', 'MOTOR', 'CHARGER')),
  old_serial VARCHAR(100),
  new_serial VARCHAR(100) NOT NULL,
  replacement_date DATE NOT NULL DEFAULT CURRENT_DATE,
  reason TEXT,
  replaced_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_ecycle_replacements_unit
  ON ecycle_part_replacements(shop_id, cycle_unit_id, created_at DESC);

ALTER TABLE ecycle_part_replacements ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation_ecycle_part_replacements ON ecycle_part_replacements;
CREATE POLICY tenant_isolation_ecycle_part_replacements ON ecycle_part_replacements
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS pan_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS aadhar_number VARCHAR(20);

ALTER TABLE firms
  ADD COLUMN IF NOT EXISTS pan_number VARCHAR(20),
  ADD COLUMN IF NOT EXISTS aadhar_number VARCHAR(20);

UPDATE firms
SET pan_number = COALESCE(pan_number, pan)
WHERE pan IS NOT NULL AND pan_number IS NULL;
