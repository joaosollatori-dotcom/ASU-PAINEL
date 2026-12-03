SET search_path TO asu, public;

ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_evaluation_mode_check;
ALTER TABLE classes ADD CONSTRAINT classes_evaluation_mode_check CHECK (length(btrim(evaluation_mode)) > 0);
ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_evaluation_mode_check;
ALTER TABLE subjects ADD CONSTRAINT subjects_evaluation_mode_check CHECK (length(btrim(evaluation_mode)) > 0);
