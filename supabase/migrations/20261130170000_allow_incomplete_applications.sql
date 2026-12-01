SET LOCAL search_path TO asu;
ALTER TABLE enrollment_applications ALTER COLUMN birth_date DROP NOT NULL;
