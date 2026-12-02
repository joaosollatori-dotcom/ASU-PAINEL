SET search_path TO asu, public;

ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS level TEXT NOT NULL DEFAULT 'LESSON';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS parent BIGINT;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS period BIGINT;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reference_start DATE;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reference_end DATE;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS bncc_skills JSONB NOT NULL DEFAULT '[]';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS methodology TEXT NOT NULL DEFAULT '';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS activities TEXT NOT NULL DEFAULT '';
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS current_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS approved_version INTEGER;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ;
ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reviewed_by UUID;

UPDATE lesson_plans SET status = 'ENVIADO' WHERE status = 'PRONTO';
UPDATE lesson_plans SET status = 'APROVADO' WHERE status = 'APLICADO';
DO $$
DECLARE constraint_name TEXT;
BEGIN
    FOR constraint_name IN
        SELECT conname FROM pg_constraint
        WHERE conrelid = 'asu.lesson_plans'::regclass AND contype = 'c'
          AND pg_get_constraintdef(oid) LIKE '%RASCUNHO%'
    LOOP
        EXECUTE format('ALTER TABLE asu.lesson_plans DROP CONSTRAINT %I', constraint_name);
    END LOOP;
END $$;
ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_status_check;
UPDATE lesson_plans SET status = 'ARQUIVADO'
WHERE status NOT IN ('RASCUNHO','ENVIADO','EM_ANALISE','APROVADO','DEVOLVIDO','ARQUIVADO');
ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_status_check
    CHECK (status IN ('RASCUNHO','ENVIADO','EM_ANALISE','APROVADO','DEVOLVIDO','ARQUIVADO'));
ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_level_check;
ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_level_check
    CHECK (level IN ('ANNUAL','PERIOD','MONTHLY','WEEKLY','LESSON'));
ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_parent_fkey;
ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_parent_fkey
    FOREIGN KEY (parent) REFERENCES lesson_plans(id) ON DELETE SET NULL;
ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_period_fkey;
ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_period_fkey
    FOREIGN KEY (period) REFERENCES academic_periods(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS lesson_plans_parent_idx ON lesson_plans(unit, parent);
CREATE INDEX IF NOT EXISTS lesson_plans_teacher_idx ON lesson_plans(unit, teacher, status);

CREATE TABLE IF NOT EXISTS lesson_plan_versions (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    snapshot JSONB NOT NULL,
    status TEXT NOT NULL,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (plan, version)
);
CREATE INDEX IF NOT EXISTS lesson_plan_versions_plan_idx ON lesson_plan_versions(plan, version DESC);

INSERT INTO lesson_plan_versions(unit, plan, version, snapshot, status, created_at)
SELECT lp.unit, lp.id, 1, to_jsonb(lp), lp.status, lp.created_at FROM lesson_plans lp
ON CONFLICT (plan, version) DO NOTHING;

CREATE TABLE IF NOT EXISTS lesson_plan_reviews (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    action TEXT NOT NULL CHECK (action IN ('SUBMIT','START_REVIEW','APPROVE','RETURN','COMMENT')),
    comment TEXT NOT NULL DEFAULT '',
    reviewer UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lesson_plan_reviews_plan_idx ON lesson_plan_reviews(plan, created_at DESC);

CREATE TABLE IF NOT EXISTS lesson_plan_comments (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    comment TEXT NOT NULL,
    author UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lesson_plan_comments_plan_idx ON lesson_plan_comments(plan, created_at DESC);

CREATE TABLE IF NOT EXISTS lesson_plan_skills (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    code TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    UNIQUE (plan, code)
);

CREATE TABLE IF NOT EXISTS lesson_plan_resources (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    url TEXT NOT NULL DEFAULT '',
    UNIQUE (plan, name)
);

CREATE TABLE IF NOT EXISTS lesson_records (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    plan BIGINT REFERENCES lesson_plans(id) ON DELETE SET NULL,
    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
    teacher INTEGER REFERENCES people(id) ON DELETE SET NULL,
    lesson_date DATE NOT NULL,
    content TEXT NOT NULL DEFAULT '',
    activities TEXT NOT NULL DEFAULT '',
    homework TEXT NOT NULL DEFAULT '',
    occurrences TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    meeting INTEGER REFERENCES meetings(id) ON DELETE SET NULL,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS lesson_records_class_idx ON lesson_records(unit, class, lesson_date DESC);
CREATE INDEX IF NOT EXISTS lesson_records_plan_idx ON lesson_records(plan);

CREATE TABLE IF NOT EXISTS homework_assignments (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    record BIGINT NOT NULL REFERENCES lesson_records(id) ON DELETE CASCADE,
    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject INTEGER REFERENCES subjects(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL DEFAULT '',
    due_on DATE,
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS homework_assignments_record_idx ON homework_assignments(record);

CREATE TABLE IF NOT EXISTS classroom_occurrences (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    record BIGINT NOT NULL REFERENCES lesson_records(id) ON DELETE CASCADE,
    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    student INTEGER REFERENCES people(id) ON DELETE SET NULL,
    description TEXT NOT NULL,
    severity TEXT NOT NULL DEFAULT 'BAIXA' CHECK (severity IN ('BAIXA','MEDIA','ALTA')),
    created_by UUID,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS classroom_occurrences_record_idx ON classroom_occurrences(record);

INSERT INTO permissions(code,module_key,description) VALUES
    ('records.read','records','Consultar registros realizados do diário'),
    ('records.manage','records','Registrar aulas realizadas, atividades e ocorrências'),
    ('lessons.review','lessons','Iniciar análise e comentar planejamentos'),
    ('lessons.approve','lessons','Aprovar ou devolver planejamentos')
ON CONFLICT (code) DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'records.read','records.manage','lessons.review','lessons.approve'
) WHERE ap.code IN ('NETWORK_ADMIN','UNIT_DIRECTOR')
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN ('records.read')
WHERE ap.code='SECRETARY'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN ('records.read','records.manage')
WHERE ap.code='TEACHER'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN ('lessons.read','grades.read')
WHERE ap.code='STUDENT'
ON CONFLICT DO NOTHING;

ALTER TABLE lesson_plan_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_plan_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_plan_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_plan_skills ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_plan_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE lesson_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE homework_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE classroom_occurrences ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE table_name TEXT;
BEGIN
    FOR table_name IN SELECT unnest(ARRAY[
        'lesson_plan_versions','lesson_plan_reviews','lesson_plan_comments','lesson_plan_skills',
        'lesson_plan_resources','lesson_records','homework_assignments','classroom_occurrences'
    ])
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS %I ON asu.%I', table_name || '_authenticated_unit', table_name);
        EXECUTE format(
            'CREATE POLICY %I ON asu.%I FOR ALL TO authenticated USING (
                EXISTS (SELECT 1 FROM asu.user_access ua
                    WHERE ua.user_id = nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid
                      AND ua.unit = asu.%I.unit AND ua.active AND ua.status = ''ACTIVE''
                      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
            ) WITH CHECK (
                EXISTS (SELECT 1 FROM asu.user_access ua
                    WHERE ua.user_id = nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid
                      AND ua.unit = asu.%I.unit AND ua.active AND ua.status = ''ACTIVE''
                      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
                      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
            )',
            table_name || '_authenticated_unit', table_name, table_name, table_name
        );
    END LOOP;
END $$;
