SET LOCAL search_path TO asu;

-- Expand quantities without changing existing stock or imposing particular measures.
ALTER TABLE stock_movements ALTER COLUMN delta TYPE numeric(15,3);
ALTER TABLE stock_movements ADD COLUMN purpose text NOT NULL DEFAULT 'Movimento';
ALTER TABLE stock_movements ADD COLUMN recipient_type text NOT NULL DEFAULT '';
ALTER TABLE stock_movements ADD COLUMN person integer REFERENCES people;
ALTER TABLE stock_movements ADD COLUMN recipient_reference text NOT NULL DEFAULT '';
CREATE INDEX stock_movements_person ON stock_movements(person);

-- Preserve the original bytes when a document is replaced.
CREATE TABLE student_document_versions (
  document bigint NOT NULL REFERENCES student_documents,
  version integer NOT NULL,
  file_name text NOT NULL,
  mime_type text NOT NULL,
  size_bytes integer NOT NULL,
  content bytea NOT NULL,
  archived_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(document, version)
);
ALTER TABLE student_document_versions ENABLE ROW LEVEL SECURITY;
