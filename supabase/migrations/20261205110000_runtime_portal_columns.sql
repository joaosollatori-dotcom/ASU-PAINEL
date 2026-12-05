SET search_path TO asu, public;

ALTER TABLE user_access ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE';
ALTER TABLE classes ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT '';
ALTER TABLE classes ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT '';
ALTER TABLE classes ADD COLUMN IF NOT EXISTS evaluation_mode TEXT NOT NULL DEFAULT 'Notas';
ALTER TABLE subjects ADD COLUMN IF NOT EXISTS evaluation_mode TEXT NOT NULL DEFAULT 'Notas';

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

CREATE INDEX IF NOT EXISTS classes_year_group_section_idx
  ON classes(year, lower(group_name), upper(section));
