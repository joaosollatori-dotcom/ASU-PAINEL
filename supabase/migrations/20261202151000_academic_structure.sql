SET search_path TO asu, public;

CREATE TABLE IF NOT EXISTS academic_periods (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    year INTEGER NOT NULL REFERENCES years(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL CHECK (position > 0),
    kind TEXT NOT NULL DEFAULT 'ETAPA',
    starts_on DATE,
    ends_on DATE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (year, position)
);
CREATE INDEX IF NOT EXISTS academic_periods_unit_idx ON academic_periods(unit, year);

INSERT INTO academic_periods(unit, year, name, position, kind)
SELECT y.unit, y.id,
    p || CASE WHEN y.periods = 4 THEN 'º Bimestre' WHEN y.periods = 3 THEN 'º Trimestre'
              WHEN y.periods = 2 THEN 'º Semestre' ELSE 'ª Etapa' END,
    p,
    CASE WHEN y.periods = 4 THEN 'BIMESTRE' WHEN y.periods = 3 THEN 'TRIMESTRE'
         WHEN y.periods = 2 THEN 'SEMESTRE' ELSE 'ETAPA' END
FROM years y CROSS JOIN LATERAL generate_series(1, y.periods) p
ON CONFLICT (year, position) DO NOTHING;

CREATE TABLE IF NOT EXISTS academic_calendars (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    year INTEGER NOT NULL REFERENCES years(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    starts_on DATE,
    ends_on DATE,
    events JSONB NOT NULL DEFAULT '[]',
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (year, name)
);
CREATE INDEX IF NOT EXISTS academic_calendars_unit_idx ON academic_calendars(unit, year);

CREATE TABLE IF NOT EXISTS class_schedules (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),
    starts_at TIME NOT NULL,
    ends_at TIME NOT NULL,
    room TEXT NOT NULL DEFAULT '',
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (class, subject, weekday, starts_at)
);
CREATE INDEX IF NOT EXISTS class_schedules_unit_idx ON class_schedules(unit, class);

CREATE OR REPLACE VIEW teacher_assignments AS
SELECT s.teacher, s.class, s.id AS subject, s.unit
FROM subjects s WHERE s.teacher IS NOT NULL;

CREATE TABLE IF NOT EXISTS scheduled_lessons (
    id BIGSERIAL PRIMARY KEY,
    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,
    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,
    subject INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,
    teacher INTEGER REFERENCES people(id) ON DELETE SET NULL,
    schedule BIGINT REFERENCES class_schedules(id) ON DELETE SET NULL,
    lesson_date DATE NOT NULL,
    starts_at TIME,
    ends_at TIME,
    status TEXT NOT NULL DEFAULT 'PLANEJADA' CHECK (status IN ('PLANEJADA','REALIZADA','CANCELADA')),
    plan BIGINT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    UNIQUE (class, subject, lesson_date, starts_at)
);
CREATE INDEX IF NOT EXISTS scheduled_lessons_teacher_idx ON scheduled_lessons(unit, teacher, lesson_date);
CREATE INDEX IF NOT EXISTS scheduled_lessons_class_idx ON scheduled_lessons(unit, class, lesson_date);

INSERT INTO permissions(code,module_key,description) VALUES
    ('calendar.read','calendar','Consultar calendário escolar e períodos'),
    ('calendar.manage','calendar','Gerenciar calendário escolar e períodos'),
    ('schedules.read','schedules','Consultar horários e aulas programadas'),
    ('schedules.manage','schedules','Gerenciar horários e aulas programadas')
ON CONFLICT (code) DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'calendar.read','calendar.manage','schedules.read','schedules.manage'
) WHERE ap.code IN ('NETWORK_ADMIN','UNIT_DIRECTOR')
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'calendar.read','calendar.manage','schedules.read','schedules.manage'
) WHERE ap.code='SECRETARY'
ON CONFLICT DO NOTHING;

INSERT INTO profile_permissions(profile,permission)
SELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (
    'calendar.read','schedules.read'
) WHERE ap.code IN ('TEACHER','STUDENT')
ON CONFLICT DO NOTHING;

ALTER TABLE academic_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE academic_calendars ENABLE ROW LEVEL SECURITY;
ALTER TABLE class_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE scheduled_lessons ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE table_name TEXT;
BEGIN
    FOR table_name IN SELECT unnest(ARRAY['academic_periods','academic_calendars','class_schedules','scheduled_lessons'])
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
