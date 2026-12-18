-- Add optional controller_no column to cycle_units for E-Cycle tracking
ALTER TABLE cycle_units
    ADD COLUMN IF NOT EXISTS controller_no VARCHAR(100);
