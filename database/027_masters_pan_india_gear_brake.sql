-- Migration 027: Add GEAR_BRAKE attribute type and gear_brake column on cycle_models & cycle_variants

ALTER TABLE master_attributes
  DROP CONSTRAINT IF EXISTS master_attributes_attribute_type_check;

ALTER TABLE master_attributes
  ADD CONSTRAINT master_attributes_attribute_type_check
  CHECK (
    attribute_type IN (
      'WHEEL_SIZE', 'COLOUR', 'GEAR_BRAKE',
      'GEAR', 'BRAKE', 'FRAME_MATERIAL', 'SUSPENSION', 'WHEEL_TYPE',
      'CYCLE_TYPE', 'USAGE', 'AGE_GROUP', 'TARGET_AUDIENCE', 'CONDITION'
    )
  );

ALTER TABLE cycle_models
  ADD COLUMN IF NOT EXISTS gear_brake VARCHAR(120);

ALTER TABLE cycle_variants
  ADD COLUMN IF NOT EXISTS gear_brake VARCHAR(120);
