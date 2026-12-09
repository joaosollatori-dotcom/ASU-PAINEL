import { sql, type Database } from './client';
import { logSchemaBootstrapFailure } from '../lib/telemetry';

const STATEMENTS: string[] = [
  "SET search_path TO asu, public",
  "CREATE TABLE IF NOT EXISTS permission_scopes (\n    code TEXT PRIMARY KEY CHECK (code IN ('OWN','CLASS','UNIT','NETWORK')),\n    name TEXT NOT NULL,\n    rank INTEGER NOT NULL\n)",
  "INSERT INTO permission_scopes(code,name,rank) VALUES\n    ('OWN','Somente registros próprios',10),\n    ('CLASS','Turmas vinculadas',30),\n    ('UNIT','Toda a unidade',60),\n    ('NETWORK','Todas as unidades',100)\nON CONFLICT (code) DO UPDATE SET name=excluded.name, rank=excluded.rank",
  "ALTER TABLE user_access ADD COLUMN IF NOT EXISTS scope TEXT",
  "UPDATE user_access ua SET scope = CASE ap.code\n    WHEN 'NETWORK_ADMIN' THEN 'NETWORK'\n    WHEN 'TEACHER' THEN 'CLASS'\n    WHEN 'STUDENT' THEN 'OWN'\n    ELSE 'UNIT' END\nFROM access_profiles ap\nWHERE ap.id = ua.profile AND (ua.scope IS NULL OR ua.scope = '')",
  "ALTER TABLE user_access ALTER COLUMN scope SET DEFAULT 'UNIT'",
  "UPDATE user_access SET scope = 'UNIT' WHERE scope IS NULL",
  "ALTER TABLE user_access ALTER COLUMN scope SET NOT NULL",
  "ALTER TABLE user_access DROP CONSTRAINT IF EXISTS user_access_scope_check",
  "ALTER TABLE user_access ADD CONSTRAINT user_access_scope_check\n    CHECK (scope IN ('OWN','CLASS','UNIT','NETWORK'))",
  "CREATE INDEX IF NOT EXISTS user_access_scope_idx ON user_access(app_user, unit, scope) WHERE active",
  "ALTER TABLE user_permission_overrides ADD COLUMN IF NOT EXISTS scope TEXT",
  "ALTER TABLE user_permission_overrides ADD COLUMN IF NOT EXISTS resource_id BIGINT",
  "ALTER TABLE user_permission_overrides DROP CONSTRAINT IF EXISTS user_permission_overrides_scope_check",
  "ALTER TABLE user_permission_overrides ADD CONSTRAINT user_permission_overrides_scope_check\n    CHECK (scope IS NULL OR scope IN ('OWN','CLASS','UNIT','NETWORK'))",
  "SET search_path TO asu, public",
  "CREATE TABLE IF NOT EXISTS academic_calendars (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    year INTEGER NOT NULL REFERENCES years(id) ON DELETE CASCADE,\n    name TEXT NOT NULL,\n    starts_on DATE,\n    ends_on DATE,\n    events JSONB NOT NULL DEFAULT '[]',\n    active BOOLEAN NOT NULL DEFAULT true,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    UNIQUE (year, name)\n)",
  "CREATE INDEX IF NOT EXISTS academic_calendars_unit_idx ON academic_calendars(unit, year)",
  "CREATE TABLE IF NOT EXISTS class_schedules (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,\n    subject INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,\n    weekday INTEGER NOT NULL CHECK (weekday BETWEEN 1 AND 7),\n    starts_at TIME NOT NULL,\n    ends_at TIME NOT NULL,\n    room TEXT NOT NULL DEFAULT '',\n    active BOOLEAN NOT NULL DEFAULT true,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    UNIQUE (class, subject, weekday, starts_at)\n)",
  "CREATE INDEX IF NOT EXISTS class_schedules_unit_idx ON class_schedules(unit, class)",
  "CREATE OR REPLACE VIEW teacher_assignments AS\nSELECT s.teacher, s.class, s.id AS subject, s.unit\nFROM subjects s WHERE s.teacher IS NOT NULL",
  "CREATE TABLE IF NOT EXISTS scheduled_lessons (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,\n    subject INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,\n    teacher INTEGER REFERENCES people(id) ON DELETE SET NULL,\n    schedule BIGINT REFERENCES class_schedules(id) ON DELETE SET NULL,\n    lesson_date DATE NOT NULL,\n    starts_at TIME,\n    ends_at TIME,\n    status TEXT NOT NULL DEFAULT 'PLANEJADA' CHECK (status IN ('PLANEJADA','REALIZADA','CANCELADA')),\n    plan BIGINT,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    UNIQUE (class, subject, lesson_date, starts_at)\n)",
  "CREATE INDEX IF NOT EXISTS scheduled_lessons_teacher_idx ON scheduled_lessons(unit, teacher, lesson_date)",
  "CREATE INDEX IF NOT EXISTS scheduled_lessons_class_idx ON scheduled_lessons(unit, class, lesson_date)",
  "INSERT INTO permissions(code,module_key,description) VALUES\n    ('calendar.read','calendar','Consultar calendário escolar e períodos'),\n    ('calendar.manage','calendar','Gerenciar calendário escolar e períodos'),\n    ('schedules.read','schedules','Consultar horários e aulas programadas'),\n    ('schedules.manage','schedules','Gerenciar horários e aulas programadas')\nON CONFLICT (code) DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (\n    'calendar.read','calendar.manage','schedules.read','schedules.manage'\n) WHERE ap.code IN ('NETWORK_ADMIN','UNIT_DIRECTOR')\nON CONFLICT DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (\n    'calendar.read','calendar.manage','schedules.read','schedules.manage'\n) WHERE ap.code='SECRETARY'\nON CONFLICT DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (\n    'calendar.read','schedules.read'\n) WHERE ap.code IN ('TEACHER','STUDENT')\nON CONFLICT DO NOTHING",
  "ALTER TABLE academic_calendars ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE class_schedules ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE scheduled_lessons ENABLE ROW LEVEL SECURITY",
  "DO $$\nDECLARE table_name TEXT;\nBEGIN\n    FOR table_name IN SELECT unnest(ARRAY['academic_calendars','class_schedules','scheduled_lessons'])\n    LOOP\n        EXECUTE format('DROP POLICY IF EXISTS %I ON asu.%I', table_name || '_authenticated_unit', table_name);\n        EXECUTE format(\n            'CREATE POLICY %I ON asu.%I FOR ALL TO authenticated USING (\n                EXISTS (SELECT 1 FROM asu.user_access ua\n                    WHERE ua.user_id = nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid\n                      AND ua.unit = asu.%I.unit AND ua.active AND ua.status = ''ACTIVE''\n                      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)\n                      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))\n            ) WITH CHECK (\n                EXISTS (SELECT 1 FROM asu.user_access ua\n                    WHERE ua.user_id = nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid\n                      AND ua.unit = asu.%I.unit AND ua.active AND ua.status = ''ACTIVE''\n                      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)\n                      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))\n            )',\n            table_name || '_authenticated_unit', table_name, table_name, table_name\n        );\n    END LOOP;\nEND $$",
  "SET search_path TO asu, public",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS level TEXT NOT NULL DEFAULT 'LESSON'",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS parent BIGINT",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reference_start DATE",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reference_end DATE",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS bncc_skills JSONB NOT NULL DEFAULT '[]'",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS methodology TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS activities TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS current_version INTEGER NOT NULL DEFAULT 1",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS approved_version INTEGER",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS submitted_at TIMESTAMPTZ",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS returned_at TIMESTAMPTZ",
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS reviewed_by UUID",
  "UPDATE lesson_plans SET status = 'ENVIADO' WHERE status = 'PRONTO'",
  "UPDATE lesson_plans SET status = 'APROVADO' WHERE status = 'APLICADO'",
  "DO $$\nDECLARE constraint_name TEXT;\nBEGIN\n    FOR constraint_name IN\n        SELECT conname FROM pg_constraint\n        WHERE conrelid = 'asu.lesson_plans'::regclass AND contype = 'c'\n    LOOP\n        EXECUTE format('ALTER TABLE asu.lesson_plans DROP CONSTRAINT %I', constraint_name);\n    END LOOP;\nEND $$",
  "ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_status_check",
  "UPDATE lesson_plans SET status = 'ARQUIVADO'\nWHERE status NOT IN ('RASCUNHO','ENVIADO','EM_ANALISE','APROVADO','DEVOLVIDO','ARQUIVADO')",
  "ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_status_check\n    CHECK (status IN ('RASCUNHO','ENVIADO','EM_ANALISE','APROVADO','DEVOLVIDO','ARQUIVADO'))",
  "ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_level_check",
  "ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_level_check\n    CHECK (level IN ('ANNUAL','PERIOD','MONTHLY','WEEKLY','LESSON'))",
  "ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_parent_fkey",
  "ALTER TABLE lesson_plans ADD CONSTRAINT lesson_plans_parent_fkey\n    FOREIGN KEY (parent) REFERENCES lesson_plans(id) ON DELETE SET NULL",
  "CREATE INDEX IF NOT EXISTS lesson_plans_parent_idx ON lesson_plans(unit, parent)",
  "CREATE INDEX IF NOT EXISTS lesson_plans_teacher_idx ON lesson_plans(unit, teacher, status)",
  "CREATE TABLE IF NOT EXISTS lesson_plan_versions (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,\n    version INTEGER NOT NULL,\n    snapshot JSONB NOT NULL,\n    status TEXT NOT NULL,\n    created_by UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    UNIQUE (plan, version)\n)",
  "CREATE INDEX IF NOT EXISTS lesson_plan_versions_plan_idx ON lesson_plan_versions(plan, version DESC)",
  "INSERT INTO lesson_plan_versions(unit, plan, version, snapshot, status, created_at)\nSELECT lp.unit, lp.id, 1, to_jsonb(lp), lp.status, lp.created_at FROM lesson_plans lp\nON CONFLICT (plan, version) DO NOTHING",
  "CREATE TABLE IF NOT EXISTS lesson_plan_reviews (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,\n    version INTEGER NOT NULL,\n    action TEXT NOT NULL CHECK (action IN ('SUBMIT','START_REVIEW','APPROVE','RETURN','COMMENT')),\n    comment TEXT NOT NULL DEFAULT '',\n    reviewer UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS lesson_plan_reviews_plan_idx ON lesson_plan_reviews(plan, created_at DESC)",
  "CREATE TABLE IF NOT EXISTS lesson_plan_comments (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,\n    version INTEGER NOT NULL,\n    comment TEXT NOT NULL,\n    author UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS lesson_plan_comments_plan_idx ON lesson_plan_comments(plan, created_at DESC)",
  "CREATE TABLE IF NOT EXISTS lesson_plan_skills (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,\n    code TEXT NOT NULL,\n    description TEXT NOT NULL DEFAULT '',\n    UNIQUE (plan, code)\n)",
  "CREATE TABLE IF NOT EXISTS lesson_plan_resources (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,\n    name TEXT NOT NULL,\n    url TEXT NOT NULL DEFAULT '',\n    UNIQUE (plan, name)\n)",
  "CREATE TABLE IF NOT EXISTS lesson_records (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    plan BIGINT REFERENCES lesson_plans(id) ON DELETE SET NULL,\n    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,\n    subject INTEGER REFERENCES subjects(id) ON DELETE SET NULL,\n    teacher INTEGER REFERENCES people(id) ON DELETE SET NULL,\n    lesson_date DATE NOT NULL,\n    content TEXT NOT NULL DEFAULT '',\n    activities TEXT NOT NULL DEFAULT '',\n    homework TEXT NOT NULL DEFAULT '',\n    occurrences TEXT NOT NULL DEFAULT '',\n    notes TEXT NOT NULL DEFAULT '',\n    created_by UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS lesson_records_class_idx ON lesson_records(unit, class, lesson_date DESC)",
  "CREATE INDEX IF NOT EXISTS lesson_records_plan_idx ON lesson_records(plan)",
  "CREATE TABLE IF NOT EXISTS homework_assignments (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    record BIGINT NOT NULL REFERENCES lesson_records(id) ON DELETE CASCADE,\n    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,\n    subject INTEGER REFERENCES subjects(id) ON DELETE SET NULL,\n    title TEXT NOT NULL,\n    description TEXT NOT NULL DEFAULT '',\n    due_on DATE,\n    created_by UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS homework_assignments_record_idx ON homework_assignments(record)",
  "CREATE TABLE IF NOT EXISTS classroom_occurrences (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    record BIGINT NOT NULL REFERENCES lesson_records(id) ON DELETE CASCADE,\n    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,\n    student INTEGER REFERENCES people(id) ON DELETE SET NULL,\n    description TEXT NOT NULL,\n    severity TEXT NOT NULL DEFAULT 'BAIXA' CHECK (severity IN ('BAIXA','MEDIA','ALTA')),\n    created_by UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS classroom_occurrences_record_idx ON classroom_occurrences(record)",
  "INSERT INTO permissions(code,module_key,description) VALUES\n    ('records.read','records','Consultar registros realizados do diário'),\n    ('records.manage','records','Registrar aulas realizadas, atividades e ocorrências'),\n    ('lessons.review','lessons','Iniciar análise e comentar planejamentos'),\n    ('lessons.approve','lessons','Aprovar ou devolver planejamentos')\nON CONFLICT (code) DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN (\n    'records.read','records.manage','lessons.review','lessons.approve'\n) WHERE ap.code IN ('NETWORK_ADMIN','UNIT_DIRECTOR')\nON CONFLICT DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN ('records.read')\nWHERE ap.code='SECRETARY'\nON CONFLICT DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN ('records.read','records.manage')\nWHERE ap.code='TEACHER'\nON CONFLICT DO NOTHING",
  "INSERT INTO profile_permissions(profile,permission)\nSELECT ap.id,p.id FROM access_profiles ap JOIN permissions p ON p.code IN ('lessons.read','grades.read')\nWHERE ap.code='STUDENT'\nON CONFLICT DO NOTHING",
  "ALTER TABLE lesson_plan_versions ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE lesson_plan_reviews ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE lesson_plan_comments ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE lesson_plan_skills ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE lesson_plan_resources ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE lesson_records ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE homework_assignments ENABLE ROW LEVEL SECURITY",
  "ALTER TABLE classroom_occurrences ENABLE ROW LEVEL SECURITY",
  "DO $$\nDECLARE table_name TEXT;\nBEGIN\n    FOR table_name IN SELECT unnest(ARRAY[\n        'lesson_plan_versions','lesson_plan_reviews','lesson_plan_comments','lesson_plan_skills',\n        'lesson_plan_resources','lesson_records','homework_assignments','classroom_occurrences'\n    ])\n    LOOP\n        EXECUTE format('DROP POLICY IF EXISTS %I ON asu.%I', table_name || '_authenticated_unit', table_name);\n        EXECUTE format(\n            'CREATE POLICY %I ON asu.%I FOR ALL TO authenticated USING (\n                EXISTS (SELECT 1 FROM asu.user_access ua\n                    WHERE ua.user_id = nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid\n                      AND ua.unit = asu.%I.unit AND ua.active AND ua.status = ''ACTIVE''\n                      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)\n                      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))\n            ) WITH CHECK (\n                EXISTS (SELECT 1 FROM asu.user_access ua\n                    WHERE ua.user_id = nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid\n                      AND ua.unit = asu.%I.unit AND ua.active AND ua.status = ''ACTIVE''\n                      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)\n                      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))\n            )',\n            table_name || '_authenticated_unit', table_name, table_name, table_name\n        );\n    END LOOP;\nEND $$"
];

const OCCURRENCE_KEY = 'occurrence-kind-stock-audience-20261203180000';
const OCCURRENCE_STATEMENTS = [
  "ALTER TABLE classroom_occurrences ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'OCORRENCIA'",
  "ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'Para alunos'",
];

const MATERIALS_KEY = 'lesson-materials-20261203';
const MATERIALS_STATEMENTS: string[] = [
  "SET search_path TO asu, public",
  "CREATE TABLE IF NOT EXISTS lesson_materials (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units,\n    source TEXT NOT NULL DEFAULT '',\n    author TEXT NOT NULL DEFAULT '',\n    youtube_url TEXT NOT NULL DEFAULT '',\n    instagram_url TEXT NOT NULL DEFAULT '',\n    site_url TEXT NOT NULL DEFAULT '',\n    created_by UUID,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS lesson_materials_unit_idx ON lesson_materials(unit, source)",
  "CREATE TABLE IF NOT EXISTS lesson_material_files (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units,\n    material BIGINT NOT NULL REFERENCES lesson_materials(id) ON DELETE CASCADE,\n    file_name TEXT NOT NULL,\n    mime_type TEXT NOT NULL DEFAULT '',\n    size_bytes INTEGER NOT NULL CHECK(size_bytes > 0),\n    content BYTEA NOT NULL,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now()\n)",
  "CREATE INDEX IF NOT EXISTS lesson_material_files_material_idx ON lesson_material_files(material)",
  "CREATE INDEX IF NOT EXISTS lesson_material_files_unit_idx ON lesson_material_files(unit)",
  "CREATE TABLE IF NOT EXISTS lesson_plan_materials (\n    unit INTEGER NOT NULL REFERENCES units ON DELETE CASCADE,\n    lesson_plan BIGINT NOT NULL REFERENCES lesson_plans(id) ON DELETE CASCADE,\n    material BIGINT NOT NULL REFERENCES lesson_materials(id) ON DELETE CASCADE,\n    PRIMARY KEY (lesson_plan, material)\n)",
  "CREATE INDEX IF NOT EXISTS lesson_plan_materials_material_idx ON lesson_plan_materials(material)",
];

const PEDAGOGICAL_KEY = 'pedagogical-20261203';
const RLS_KEY = 'asu-rls-20261203';
const LEGACY_KEY = 'lesson-plans-legacy-20261203';
const SECTION_KEY = 'lesson-plans-section-20261203';
const NOTIFICATION_VIEWS_KEY = 'notification-views-20261204';
const PORTAL_SCHEMA_KEY = 'portal-schema-columns-20261205';
const NOTIFICATION_VIEWS_STATEMENTS = [
  "CREATE TABLE IF NOT EXISTS notification_views (app_user BIGINT NOT NULL REFERENCES app_users(id) ON DELETE CASCADE, unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE, notification_key TEXT NOT NULL, viewed_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (app_user, unit, notification_key))",
];
const PORTAL_SCHEMA_COLUMNS = [
  "ALTER TABLE user_access ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'ACTIVE'",
  "ALTER TABLE classes ADD COLUMN IF NOT EXISTS group_name TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE classes ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT ''",
  "ALTER TABLE classes ADD COLUMN IF NOT EXISTS evaluation_mode TEXT NOT NULL DEFAULT 'Notas'",
  "ALTER TABLE subjects ADD COLUMN IF NOT EXISTS evaluation_mode TEXT NOT NULL DEFAULT 'Notas'",
  "UPDATE classes SET group_name = CASE WHEN name ~ '^(.+)[[:space:]]+[A-Za-z]$' THEN regexp_replace(name, '[[:space:]]+[A-Za-z]$', '') ELSE name END, section = CASE WHEN name ~ '^(.+)[[:space:]]+[A-Za-z]$' THEN upper(substring(name from '([A-Za-z])$')) ELSE '' END WHERE group_name = ''",
  'CREATE INDEX IF NOT EXISTS classes_year_group_section_idx ON classes(year, lower(group_name), upper(section))',
];

// Bancos antigos criaram estas colunas como NOT NULL; o serviço passou a preenchê-las.
const LEGACY_COLUMNS = [
  'ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS school_class INTEGER NOT NULL DEFAULT 0',
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS period_type TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS starts_on DATE NOT NULL DEFAULT CURRENT_DATE',
  'ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS ends_on DATE NOT NULL DEFAULT CURRENT_DATE',
];

// A turma é opcional no formulário; a classe é derivada da turma escolhida.
const SECTION_COLUMNS = [
  "ALTER TABLE lesson_plans ADD COLUMN IF NOT EXISTS section TEXT NOT NULL DEFAULT ''",
  'ALTER TABLE lesson_plans ALTER COLUMN school_class DROP NOT NULL',
  "UPDATE lesson_plans lp SET section = coalesce(c.section, '') FROM classes c WHERE c.id = lp.class AND c.unit = lp.unit AND lp.section = ''",
];

// O schema `asu` não é exposto pelo PostgREST (apenas public/graphql_public) e o
// Worker usa um único usuário, aplicando autorização no código. RLS aqui não
// protege nada externamente e bloqueia a própria aplicação quando a política
// depende de `request.jwt.claim.sub`.
const DISABLE_RLS = `DO $$
DECLARE table_name TEXT;
BEGIN
    FOR table_name IN
        SELECT c.relname FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'asu' AND c.relkind = 'r' AND c.relrowsecurity
    LOOP
        EXECUTE format('ALTER TABLE asu.%I DISABLE ROW LEVEL SECURITY', table_name);
    END LOOP;
END $$`;

const EVALUATION_KEY = 'evaluation-modes-20261203';
const EVALUATION_TEXT_KEY = 'evaluation-text-20261203170000';
const EVALUATION_MODES = [
  'ALTER TABLE classes DROP CONSTRAINT IF EXISTS classes_evaluation_mode_check',
  'ALTER TABLE subjects DROP CONSTRAINT IF EXISTS subjects_evaluation_mode_check',
  "ALTER TABLE classes ADD CONSTRAINT classes_evaluation_mode_check CHECK (length(btrim(evaluation_mode)) > 0)",
  "ALTER TABLE subjects ADD CONSTRAINT subjects_evaluation_mode_check CHECK (length(btrim(evaluation_mode)) > 0)",
];

const DIARY_KEY = 'daily-diary-20261203';
const DIARY_STATEMENTS = [
  'DROP TABLE IF EXISTS closures',
  'DROP TABLE IF EXISTS marks',
  'ALTER TABLE lesson_plans DROP CONSTRAINT IF EXISTS lesson_plans_period_fkey',
  'ALTER TABLE lesson_plans DROP COLUMN IF EXISTS period',
  'DROP TABLE IF EXISTS academic_periods CASCADE',
  'ALTER TABLE years DROP COLUMN IF EXISTS periods',
  "CREATE TABLE IF NOT EXISTS diary_days (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    class INTEGER NOT NULL REFERENCES classes(id) ON DELETE CASCADE,\n    subject INTEGER NOT NULL REFERENCES subjects(id) ON DELETE CASCADE,\n    lesson_date DATE NOT NULL,\n    had_class BOOLEAN NOT NULL DEFAULT false,\n    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),\n    UNIQUE (class, subject, lesson_date)\n)",
  "CREATE INDEX IF NOT EXISTS diary_days_unit_class_idx ON diary_days(unit, class, lesson_date)",
  "CREATE TABLE IF NOT EXISTS diary_entries (\n    id BIGSERIAL PRIMARY KEY,\n    unit INTEGER NOT NULL REFERENCES units(id) ON DELETE CASCADE,\n    day BIGINT NOT NULL REFERENCES diary_days(id) ON DELETE CASCADE,\n    enrollment BIGINT NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,\n    grade NUMERIC(4,1) CHECK (grade BETWEEN 0 AND 10),\n    attendance TEXT NOT NULL CHECK (attendance IN ('P', 'F')),\n    notes TEXT NOT NULL DEFAULT '',\n    UNIQUE (day, enrollment)\n)",
  "CREATE INDEX IF NOT EXISTS diary_entries_day_idx ON diary_entries(day)",
  "CREATE INDEX IF NOT EXISTS diary_entries_enrollment_idx ON diary_entries(enrollment)",
];

let ready: Promise<void> | null = null;

export function ensurePedagogicalSchema(db: Database): Promise<void> {
  ready ??= (async () => {
    await apply(db).catch((error) => {
      logSchemaBootstrapFailure('pedagogical_schema', error);
    });
    await runOnce(db, NOTIFICATION_VIEWS_KEY, NOTIFICATION_VIEWS_STATEMENTS).catch((error) => {
      logSchemaBootstrapFailure('notification_views_table', error);
    });
    await applyMaterials(db).catch((error) => {
      logSchemaBootstrapFailure('materials_schema', error);
    });
    await runOnce(db, RLS_KEY, DISABLE_RLS).catch((error) => {
      logSchemaBootstrapFailure('disable_asu_rls', error);
    });
    await runOnce(db, LEGACY_KEY, LEGACY_COLUMNS).catch((error) => {
      logSchemaBootstrapFailure('lesson_plans_legacy_columns', error);
    });
    await runOnce(db, PORTAL_SCHEMA_KEY, PORTAL_SCHEMA_COLUMNS).catch((error) => {
      logSchemaBootstrapFailure('portal_schema_columns', error);
    });
    await runOnce(db, 'lesson-material-email-20261209', [
      "ALTER TABLE lesson_materials ADD COLUMN IF NOT EXISTS email TEXT NOT NULL DEFAULT ''",
    ]).catch((error) => {
      logSchemaBootstrapFailure('lesson_material_email', error);
    });
    await runOnce(db, 'calendar-permissions-20261209', "DO $migration$\nBEGIN\nALTER TABLE asu.academic_calendars ADD COLUMN IF NOT EXISTS created_by UUID;\nINSERT INTO asu.permissions(code,module_key,description) VALUES\n  ('calendar.create','calendar','Criar calendários'),\n  ('calendar.update.own','calendar','Editar calendários próprios'),\n  ('calendar.update.any','calendar','Editar calendários da unidade'),\n  ('calendar.delete.own','calendar','Excluir calendários próprios'),\n  ('calendar.delete.any','calendar','Excluir calendários da unidade')\nON CONFLICT (code) DO NOTHING;\nINSERT INTO asu.profile_permissions(profile,permission)\nSELECT pp.profile,new.id\nFROM asu.profile_permissions pp\nJOIN asu.permissions old ON old.id=pp.permission AND old.code='calendar.manage'\nCROSS JOIN asu.permissions new\nWHERE new.code IN ('calendar.create','calendar.update.own','calendar.update.any','calendar.delete.own','calendar.delete.any')\nON CONFLICT DO NOTHING;\nINSERT INTO asu.user_permission_overrides(user_access,permission,effect,created_by,created_at,scope,resource_id)\nSELECT u.user_access,new.id,u.effect,u.created_by,u.created_at,u.scope,u.resource_id\nFROM asu.user_permission_overrides u\nJOIN asu.permissions old ON old.id=u.permission AND old.code='calendar.manage'\nCROSS JOIN asu.permissions new\nWHERE new.code IN ('calendar.create','calendar.update.own','calendar.update.any','calendar.delete.own','calendar.delete.any')\nON CONFLICT DO NOTHING;\nDELETE FROM asu.permissions WHERE code='calendar.manage';\nEND $migration$;\n").catch((error) => {
      logSchemaBootstrapFailure('calendar_permissions', error);
    });
    await runOnce(db, SECTION_KEY, SECTION_COLUMNS).catch((error) => {
      logSchemaBootstrapFailure('lesson_plans_section', error);
    });
    await runOnce(db, EVALUATION_KEY, EVALUATION_MODES).catch((error) => {
      logSchemaBootstrapFailure('evaluation_modes', error);
    });
    await runOnce(db, OCCURRENCE_KEY, OCCURRENCE_STATEMENTS).catch((error) => {
      logSchemaBootstrapFailure('occurrence_and_stock_audience', error);
    });
    await runOnce(db, EVALUATION_TEXT_KEY, EVALUATION_MODES).catch((error) => {
      logSchemaBootstrapFailure('evaluation_text', error);
    });
    await runOnce(db, DIARY_KEY, DIARY_STATEMENTS).catch((error) => {
      logSchemaBootstrapFailure('daily_diary', error);
    });
  })();
  return ready;
}

async function markerTable(db: Database): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS schema_bootstrap (
      key TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);
}

async function applied(db: Database, key: string): Promise<boolean> {
  const done = await db.execute(sql`SELECT 1 FROM schema_bootstrap WHERE key = ${key} LIMIT 1`);
  return Array.from(done as unknown as unknown[]).length > 0;
}

async function markApplied(db: Database, key: string): Promise<void> {
  await db.execute(sql`INSERT INTO schema_bootstrap(key) VALUES (${key}) ON CONFLICT DO NOTHING`);
}

async function apply(db: Database): Promise<void> {
  await markerTable(db);
  if (await applied(db, PEDAGOGICAL_KEY)) return;
  for (const statement of STATEMENTS) {
    await db.execute(sql.raw(statement));
  }
  await markApplied(db, PEDAGOGICAL_KEY);
}

async function applyMaterials(db: Database): Promise<void> {
  await markerTable(db);
  if (await applied(db, MATERIALS_KEY)) return;
  for (const statement of MATERIALS_STATEMENTS) {
    await db.execute(sql.raw(statement));
  }
  await markApplied(db, MATERIALS_KEY);
}

async function runOnce(db: Database, key: string, statements: string | string[]): Promise<void> {
  await markerTable(db);
  if (await applied(db, key)) return;
  for (const statement of Array.isArray(statements) ? statements : [statements]) {
    await db.execute(sql.raw(statement));
  }
  await markApplied(db, key);
}
