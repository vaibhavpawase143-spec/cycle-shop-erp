-- Allow wholesale multi-unit line items (quantity >= 1) in sales_items
ALTER TABLE sales_items
  DROP CONSTRAINT IF EXISTS sales_items_quantity_check;

ALTER TABLE sales_items
  ADD CONSTRAINT sales_items_quantity_check CHECK (quantity >= 1);
