SET LOCAL search_path TO asu, public;

ALTER TABLE stock_items
    ADD COLUMN IF NOT EXISTS variations jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE stock_items
    DROP CONSTRAINT IF EXISTS stock_items_variations_array;

ALTER TABLE stock_items
    ADD CONSTRAINT stock_items_variations_array
    CHECK (jsonb_typeof(variations) = 'array' AND jsonb_array_length(variations) <= 50);
