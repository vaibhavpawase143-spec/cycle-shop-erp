-- Allow SOLD_RETAIL and SOLD_WHOLESALE statuses on cycle_units
ALTER TABLE cycle_units
  DROP CONSTRAINT IF EXISTS cycle_units_status_check;

ALTER TABLE cycle_units
  ADD CONSTRAINT cycle_units_status_check
  CHECK (status IN ('AVAILABLE', 'IN_STOCK', 'SOLD', 'SOLD_RETAIL', 'SOLD_WHOLESALE', 'RETURNED', 'DAMAGED', 'RESERVED'));
