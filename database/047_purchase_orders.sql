-- ============================================================================
-- CyclePro ERP - Purchase Orders (PO -> GRN Validation & Stock-In)
-- Idempotent migration with RLS scoped by app.current_shop_id
-- ============================================================================

CREATE TABLE IF NOT EXISTS purchase_orders (
  id UUID PRIMARY KEY,
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  firm_id UUID NULL REFERENCES firms(id) ON DELETE SET NULL,
  supplier_id UUID NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  po_no VARCHAR(64) NOT NULL,
  scope VARCHAR(20) NOT NULL DEFAULT 'BOTH'
    CHECK (scope IN ('CYCLE', 'SPARE_PARTS', 'BOTH')),
  status VARCHAR(20) NOT NULL DEFAULT 'DRAFT'
    CHECK (status IN ('DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CANCELLED')),
  supplier_phone VARCHAR(40),
  supplier_email VARCHAR(200),
  gst_mode VARCHAR(20) NOT NULL DEFAULT 'REGULAR'
    CHECK (gst_mode IN ('REGULAR', 'COMPOSITION', 'NON_GST')),
  notes TEXT,
  subtotal NUMERIC(14, 2) NOT NULL DEFAULT 0,
  gst_total NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  dispatch_logs JSONB NOT NULL DEFAULT '[]'::jsonb,
  grn_idempotency_key VARCHAR(120),
  grn_received_at TIMESTAMPTZ,
  created_by UUID NULL REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (shop_id, po_no)
);

CREATE TABLE IF NOT EXISTS purchase_order_items (
  id UUID PRIMARY KEY,
  shop_id UUID NOT NULL REFERENCES shops(id) ON DELETE CASCADE,
  po_id UUID NOT NULL REFERENCES purchase_orders(id) ON DELETE CASCADE,
  item_scope VARCHAR(20) NOT NULL DEFAULT 'SPARE_PARTS'
    CHECK (item_scope IN ('CYCLE', 'SPARE_PARTS')),
  spare_part_id UUID NULL REFERENCES spare_parts(id) ON DELETE SET NULL,
  variant_id UUID NULL,
  sku VARCHAR(120),
  item_name VARCHAR(240) NOT NULL,
  hsn_code VARCHAR(32),
  unit_code VARCHAR(10) NOT NULL DEFAULT 'PC'
    CHECK (unit_code IN ('PC', 'PR', 'ST', 'UNIT')),
  ordered_qty INTEGER NOT NULL CHECK (ordered_qty > 0),
  received_qty INTEGER NOT NULL DEFAULT 0 CHECK (received_qty >= 0),
  damaged_qty INTEGER NOT NULL DEFAULT 0 CHECK (damaged_qty >= 0),
  unit_rate NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (unit_rate >= 0),
  gst_rate NUMERIC(5, 2) NOT NULL DEFAULT 0 CHECK (gst_rate >= 0 AND gst_rate <= 100),
  selling_price NUMERIC(12, 2) NOT NULL DEFAULT 0 CHECK (selling_price >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_purchase_orders_shop_firm_status
  ON purchase_orders (shop_id, firm_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_purchase_order_items_po
  ON purchase_order_items (shop_id, po_id);

ALTER TABLE purchase_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE purchase_order_items ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS purchase_orders_shop_isolation ON purchase_orders;
CREATE POLICY purchase_orders_shop_isolation ON purchase_orders
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);

DROP POLICY IF EXISTS purchase_order_items_shop_isolation ON purchase_order_items;
CREATE POLICY purchase_order_items_shop_isolation ON purchase_order_items
  USING (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid)
  WITH CHECK (shop_id = NULLIF(current_setting('app.current_shop_id', true), '')::uuid);
