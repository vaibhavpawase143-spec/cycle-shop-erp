-- Batch 3: Instant Demo Free Trial & Super Admin Registered vs Trial Shop Separation

ALTER TABLE shops
  ADD COLUMN IF NOT EXISTS account_type VARCHAR(20) NOT NULL DEFAULT 'REGISTERED',
  ADD COLUMN IF NOT EXISTS demo_seeded BOOLEAN NOT NULL DEFAULT FALSE;

UPDATE shops s
SET account_type = CASE
  WHEN EXISTS (
    SELECT 1 FROM licenses l
    WHERE l.shop_id = s.id
      AND l.plan_type IN ('MONTHLY', 'QUARTERLY', 'YEARLY', 'MULTI_YEAR')
  ) THEN 'REGISTERED'
  WHEN EXISTS (
    SELECT 1 FROM licenses l
    WHERE l.shop_id = s.id
      AND l.plan_type LIKE 'TRIAL%'
  ) THEN 'TRIAL_DEMO'
  ELSE 'REGISTERED'
END;
