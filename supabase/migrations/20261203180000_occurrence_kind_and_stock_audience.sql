SET search_path TO asu, public;

ALTER TABLE classroom_occurrences ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'OCORRENCIA';
ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'Para alunos';
