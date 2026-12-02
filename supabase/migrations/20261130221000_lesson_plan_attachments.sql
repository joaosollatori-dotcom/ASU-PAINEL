SET search_path TO asu, public;

CREATE TABLE IF NOT EXISTS lesson_plan_attachments (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units,
    lesson_plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
    content BYTEA NOT NULL,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_plan_attachments_plan_idx ON lesson_plan_attachments(lesson_plan);
CREATE INDEX IF NOT EXISTS lesson_plan_attachments_unit_idx ON lesson_plan_attachments(unit);
