-- Migration 026: Extend master_attributes types to include WHEEL_SIZE and COLOUR

ALTER TABLE master_attributes
  DROP CONSTRAINT IF EXISTS master_attributes_attribute_type_check;

ALTER TABLE master_attributes
  ADD CONSTRAINT master_attributes_attribute_type_check
  CHECK (
    attribute_type IN (
      'WHEEL_SIZE', 'COLOUR',
      'GEAR', 'BRAKE', 'FRAME_MATERIAL', 'SUSPENSION', 'WHEEL_TYPE',
      'CYCLE_TYPE', 'USAGE', 'AGE_GROUP', 'TARGET_AUDIENCE', 'CONDITION'
    )
  );
