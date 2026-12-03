SET search_path TO asu, public;

CREATE TABLE IF NOT EXISTS lesson_materials (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units,
    source TEXT NOT NULL DEFAULT '',
    author TEXT NOT NULL DEFAULT '',
    youtube_url TEXT NOT NULL DEFAULT '',
    instagram_url TEXT NOT NULL DEFAULT '',
    site_url TEXT NOT NULL DEFAULT '',
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_materials_unit_idx ON lesson_materials(unit, source);

CREATE TABLE IF NOT EXISTS lesson_material_files (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units,
    material BIGINT NOT NULL REFERENCES lesson_materials(id) ON DELETE CASCADE,
    file_name TEXT NOT NULL,
    mime_type TEXT NOT NULL DEFAULT '',
    size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),
    content BYTEA NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS lesson_material_files_material_idx ON lesson_material_files(material);
CREATE INDEX IF NOT EXISTS lesson_material_files_unit_idx ON lesson_material_files(unit);

CREATE TABLE IF NOT EXISTS lesson_plan_materials (
    unit INTEGER NOT NULL REFERENCES units ON DELETE CASCADE,
    lesson_plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    material BIGINT NOT NULL REFERENCES lesson_materials(id) ON DELETE CASCADE,
    PRIMARY KEY (lesson_plan, material)
);

CREATE INDEX IF NOT EXISTS lesson_plan_materials_material_idx ON lesson_plan_materials(material);
