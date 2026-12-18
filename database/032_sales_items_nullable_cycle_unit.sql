-- Allow sales_items.cycle_unit_id to be NULL for pure-bulk Wholesale sales and Owner backorders
ALTER TABLE sales_items
  ALTER COLUMN cycle_unit_id DROP NOT NULL;
