SET LOCAL search_path TO asu;
-- Preserve the existing numerical diary for existing classes; new classes choose a mode explicitly.
ALTER TABLE classes ADD COLUMN evaluation_mode text NOT NULL DEFAULT 'Notas'
 CHECK(evaluation_mode IN ('Não definido','Notas','Frequência','Descritivo','Sem classificação'));
ALTER TABLE uniform_requests ADD COLUMN stock_item integer REFERENCES stock_items;
ALTER TABLE uniform_requests ADD COLUMN delivered_movement integer REFERENCES stock_movements;
ALTER TABLE uniform_requests ADD COLUMN returned_movement integer REFERENCES stock_movements;
CREATE INDEX uniform_requests_stock_item ON uniform_requests(stock_item);
CREATE INDEX uniform_requests_delivered_movement ON uniform_requests(delivered_movement);
CREATE INDEX uniform_requests_returned_movement ON uniform_requests(returned_movement);
