ALTER TABLE cycle_units
  ADD COLUMN IF NOT EXISTS qr_payload TEXT;

CREATE OR REPLACE FUNCTION public.set_cycle_unit_qr_payload()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  shop_code TEXT;
BEGIN
  SELECT s.code
  INTO shop_code
  FROM public.shops s
  WHERE s.id = NEW.shop_id;

  NEW.qr_payload := 'CP|' || COALESCE(shop_code, '') || '|' || NEW.frame_number;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS cycle_units_set_qr_payload ON cycle_units;
CREATE TRIGGER cycle_units_set_qr_payload
BEFORE INSERT OR UPDATE ON cycle_units
FOR EACH ROW
EXECUTE FUNCTION public.set_cycle_unit_qr_payload();

UPDATE cycle_units cu
SET qr_payload = 'CP|' || COALESCE(s.code, '') || '|' || cu.frame_number
FROM shops s
WHERE s.id = cu.shop_id;

ALTER TABLE cycle_units
  ALTER COLUMN qr_payload SET NOT NULL;
