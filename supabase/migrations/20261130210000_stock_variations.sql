ALTER TABLE stock_items
    ADD COLUMN variations jsonb NOT NULL DEFAULT '[]'::jsonb;

ALTER TABLE stock_items
    ADD CONSTRAINT stock_items_variations_array
    CHECK (jsonb_typeof(variations) = 'array' AND jsonb_array_length(variations) <= 50);
