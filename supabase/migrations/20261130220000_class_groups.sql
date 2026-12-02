SET search_path TO asu, public;

-- A turma é o grupo (ex.: Esmeralda) e a classe é a subdivisão (ex.: A ou B).
ALTER TABLE classes ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT '';
ALTER TABLE classes ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT '';

UPDATE classes
SET group_name = CASE
      WHEN name ~ '^(.+)[[:space:]]+[A-Za-z]$' THEN regexp_replace(name, '[[:space:]]+[A-Za-z]$', '')
      ELSE name
    END,
    section = CASE
      WHEN name ~ '^(.+)[[:space:]]+[A-Za-z]$' THEN upper(substring(name from '([A-Za-z])$'))
      ELSE ''
    END
WHERE group_name = '';

CREATE INDEX IF NOT EXISTS classes_year_group_section_idx ON classes(year, lower(group_name), upper(section));
