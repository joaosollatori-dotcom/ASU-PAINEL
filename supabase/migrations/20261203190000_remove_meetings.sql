SET search_path TO asu, public;

ALTER TABLE lesson_records DROP CONSTRAINT IF EXISTS lesson_records_meeting_fkey;
ALTER TABLE lesson_records DROP COLUMN IF EXISTS meeting;

DROP TABLE IF EXISTS meeting_attendance_history;
DROP TABLE IF EXISTS meeting_attendance;
DROP TABLE IF EXISTS meetings;
