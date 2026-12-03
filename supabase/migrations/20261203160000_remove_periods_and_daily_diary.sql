DROP TABLE IF EXISTS closures;
DROP TABLE IF EXISTS marks;

CREATE TABLE IF NOT EXISTS diary_days (
  id BIGSERIAL PRIMARY KEY,
  unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
  subject INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
  lesson_date DATE NOT NULL,
  had_class BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (class, subject, lesson_date)
);
CREATE INDEX IF NOT EXISTS diary_days_unit_class_idx ON diary_days(unit, class, lesson_date);

CREATE TABLE IF NOT EXISTS diary_entries (
  id BIGSERIAL PRIMARY KEY,
  unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
  day BIGINT NOT NULL REFERENCES diary_days(id) ON DELETE CASCADE,
  enrollment BIGINT NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  grade NUMERIC(4,1) CHECK (grade BETWEEN 0 AND 10),
  attendance TEXT NOT NULL CHECK (attendance IN ('P', 'F')),
  notes TEXT NOT NULL DEFAULT '',
  UNIQUE (day, enrollment)
);
CREATE INDEX IF NOT EXISTS diary_entries_day_idx ON diary_entries(day);
CREATE INDEX IF NOT EXISTS diary_entries_enrollment_idx ON diary_entries(enrollment);

ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_period_fkey;
ALTER TABLE lesson_plans DROP COLUMN IF EXISTS period;
DROP TABLE IF EXISTS academic_periods CASCADE;
ALTER TABLE years DROP COLUMN IF EXISTS periods;
