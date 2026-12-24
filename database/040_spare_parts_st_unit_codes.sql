-- ============================================================================
-- CyclePro India - Allow ST (Set) and UNIT (Unit / Packet / Box) in Spare Parts
-- ============================================================================

ALTER TABLE spare_parts
    DROP CONSTRAINT IF EXISTS spare_parts_unit_code_check;
ALTER TABLE spare_parts
    ADD CONSTRAINT spare_parts_unit_code_check
    CHECK (unit_code IN ('PC', 'PR', 'ST', 'UNIT'));

ALTER TABLE spare_part_grn_items
    DROP CONSTRAINT IF EXISTS spare_part_grn_items_unit_code_check;
ALTER TABLE spare_part_grn_items
    ADD CONSTRAINT spare_part_grn_items_unit_code_check
    CHECK (unit_code IN ('PC', 'PR', 'ST', 'UNIT'));
