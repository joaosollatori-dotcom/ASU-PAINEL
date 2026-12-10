const { test } = require('node:test');
const assert = require('node:assert/strict');
const { PGlite } = require('@electric-sql/pglite');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '..');

test('migrações preservam registros; quantidades mantêm precisão; acessos e matrículas permanecem consistentes', async () => {
  const db = new PGlite();
  try {
    await db.exec('CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);');
    for (const file of fs.readdirSync(path.join(root, 'supabase/migrations')).sort()) {
      await db.exec('BEGIN;' + fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8') + ';COMMIT;');
      if (file === '20261128171100_enrollment_indexes.sql') {
        await db.exec(`SET search_path TO asu;
          INSERT INTO people(id,unit,name,category,birth) VALUES(1,1,'Participante','Aluno','2010-01-01');
          INSERT INTO years(id,unit,name,periods,min_grade,min_attendance) VALUES(1,1,'2026',4,6,75);
          INSERT INTO classes(id,unit,year,name,course,stage,grade,shift,capacity) VALUES(1,1,1,'Grupo','Matemática','','','Tarde',10);
          INSERT INTO subjects(id,unit,class,name) VALUES(1,1,1,'Matemática');
          INSERT INTO enrollments(id,unit,student,class,year,origin,status,notes) VALUES(1,1,1,1,1,'Presencial','Ativa','Preservar observação');
          INSERT INTO stock_items(id,unit,name,code,measure) VALUES(1,1,'Alimento','AL','kg');
          INSERT INTO stock_movements(unit,item,delta,note) VALUES(1,1,10,'Saldo anterior');`);
      }
    }
    await db.exec('SET search_path TO asu;');

    const rlsTables = await db.query(
      "SELECT c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'asu' AND c.relkind = 'r' AND c.relrowsecurity",
    );
    assert.deepEqual(rlsTables.rows.map((row) => row.relname), [], 'RLS desabilitado no schema asu');

    assert.equal((await db.query('SELECT notes FROM enrollments WHERE id=1')).rows[0].notes, 'Preservar observação');
    assert.equal((await db.query('SELECT evaluation_mode FROM classes WHERE id=1')).rows[0].evaluation_mode, 'Notas');
    const classColumns = await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='asu' AND table_name='classes'");
    for (const column of ['group_name', 'section']) {
      assert.ok(classColumns.rows.some((row) => row.column_name === column), `coluna ${column}`);
    }
    const migratedClass = (await db.query('SELECT group_name, section FROM classes WHERE id=1')).rows[0];
    assert.equal(migratedClass.group_name, 'Grupo');
    assert.equal(migratedClass.section, '');
    const attachmentTable = await db.query("SELECT table_name FROM information_schema.tables WHERE table_schema='asu' AND table_name='lesson_plan_attachments'");
    assert.equal(attachmentTable.rows.length, 1);

    await db.exec('INSERT INTO stock_movements(unit,item,delta) VALUES(1,1,-0.125),(1,1,0.001);');
    assert.equal(Number((await db.query('SELECT sum(delta) total FROM stock_movements')).rows[0].total), 9.876);

    await db.exec("INSERT INTO student_documents(unit,student,document_type,display_name,file_name,size_bytes,content,status) VALUES(1,1,'ID','Documento','anterior.pdf',3,decode('010203','hex'),'Entregue')");
    await db.exec('INSERT INTO student_document_versions(document,version,file_name,mime_type,size_bytes,content) SELECT id,version,file_name,mime_type,size_bytes,content FROM student_documents');
    await db.exec("UPDATE student_documents SET content=decode('040506','hex'),version=version+1");
    assert.equal((await db.query("SELECT encode(content,'hex') bytes FROM student_document_versions")).rows[0].bytes, '010203');

    const profiles = await db.query('SELECT code, name FROM access_profiles WHERE active ORDER BY code');
    assert.deepEqual(profiles.rows.map((row) => row.code), ['NETWORK_ADMIN', 'SECRETARY', 'STUDENT', 'TEACHER', 'UNIT_DIRECTOR']);
    assert.equal(profiles.rows.find((row) => row.code === 'NETWORK_ADMIN').name, 'Administrador do sistema');
    assert.equal(profiles.rows.find((row) => row.code === 'UNIT_DIRECTOR').name, 'Diretor');
    assert.equal(profiles.rows.find((row) => row.code === 'SECRETARY').name, 'Secretário');
    assert.equal(profiles.rows.find((row) => row.code === 'TEACHER').name, 'Professor');
    assert.equal(profiles.rows.find((row) => row.code === 'STUDENT').name, 'Aluno');
    const permissions = await db.query('SELECT code FROM permissions');
    for (const code of ['users.manage', 'users.approve', 'network.manage', 'enrollment.create', 'academic.read']) {
      assert.ok(permissions.rows.some((row) => row.code === code), `permissão ${code}`);
    }
    assert.ok((await db.query('SELECT count(*)::int n FROM profile_management')).rows[0].n > 0);

    const columns = await db.query("SELECT column_name FROM information_schema.columns WHERE table_schema='asu' AND table_name='user_access'");
    for (const column of ['app_user', 'status', 'valid_from', 'valid_until']) {
      assert.ok(columns.rows.some((row) => row.column_name === column), `coluna ${column}`);
    }
    assert.equal((await db.query('SELECT count(*)::int n FROM access_invitations')).rows[0].n, 0);

    const applicationColumns = await db.query("SELECT column_name, is_nullable FROM information_schema.columns WHERE table_schema='asu' AND table_name='enrollment_applications'");
    assert.ok(applicationColumns.rows.some((row) => row.column_name === 'student'));
    assert.equal(applicationColumns.rows.find((row) => row.column_name === 'birth_date').is_nullable, 'YES');

    await db.exec("INSERT INTO people(id,unit,name,category,birth) VALUES(2,1,'Participante Pré','Aluno','2011-01-01');");
    await db.query("INSERT INTO enrollment_applications(id,unit,year,kind,student,student_name,birth_date,guardian_name,guardian_phone) VALUES(2,1,1,'Rematrícula',2,'Participante Pré','2011-01-01','Responsável','000')");
    await assert.rejects(db.query("INSERT INTO enrollment_applications(id,unit,year,kind,student,student_name,birth_date,guardian_name,guardian_phone) VALUES(3,1,1,'Rematrícula',2,'Participante Pré','2011-01-01','Responsável','000')"));
    await db.query("UPDATE enrollment_applications SET status='Cancelada' WHERE student=2");
    await db.query("INSERT INTO enrollment_applications(id,unit,year,kind,student,student_name,birth_date,guardian_name,guardian_phone) VALUES(3,1,1,'Rematrícula',2,'Participante Pré','2011-01-01','Responsável','000')");
    assert.equal((await db.query('SELECT count(*)::int total FROM enrollment_applications WHERE student=2')).rows[0].total, 2);

    await db.exec("INSERT INTO enrollments(id,unit,student,class,year,origin,status) VALUES(2,1,2,1,1,'Histórico da unidade','Concluída');");
    assert.equal((await db.query("SELECT count(*)::int total FROM enrollments WHERE student=2 AND status='Concluída'")).rows[0].total, 1);
  } finally {
    await db.close();
  }
});

test('migração do calendário preserva negações e vínculos no schema legado', async () => {
  const db = new PGlite();
  try {
    await db.exec(`
      CREATE SCHEMA asu;
      CREATE TABLE asu.academic_calendars (id integer PRIMARY KEY);
      CREATE TABLE asu.user_access (id bigint PRIMARY KEY);
      INSERT INTO asu.user_access VALUES (1), (2);
      CREATE TABLE asu.permissions (
        id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
        code text UNIQUE, module_key text, description text
      );
      INSERT INTO asu.permissions (code, module_key) VALUES ('calendar.manage', 'calendar');
      CREATE TABLE asu.profile_permissions (
        profile integer, permission integer REFERENCES asu.permissions ON DELETE CASCADE,
        PRIMARY KEY (profile, permission)
      );
      INSERT INTO asu.profile_permissions VALUES (1, 1);
      CREATE TABLE asu.user_permission_overrides (
        user_access_id bigint REFERENCES asu.user_access,
        permission integer REFERENCES asu.permissions ON DELETE CASCADE,
        granted boolean NOT NULL,
        changed_by uuid, changed_at timestamptz NOT NULL DEFAULT now(),
        user_access integer, effect text NOT NULL DEFAULT 'ALLOW', scope text, resource_id bigint,
        PRIMARY KEY (user_access_id, permission)
      );
      INSERT INTO asu.user_permission_overrides
        (user_access_id, permission, granted, changed_at, scope, resource_id)
      VALUES (1, 1, false, '2026-12-01T00:00:00Z', 'UNIT', 10);
      CREATE TABLE asu.schema_bootstrap (key text PRIMARY KEY);
    `);

    const migration = fs.readFileSync(path.join(root, 'supabase/migrations/20261209133000_calendar_permissions.sql'), 'utf8');
    await db.exec(migration);
    await db.exec(migration);
    const { rows } = await db.query(`
      SELECT effect, scope, resource_id::int, created_at = '2026-12-01T00:00:00Z'::timestamptz AS same_date
      FROM asu.user_permission_overrides WHERE user_access = 1
    `);
    assert.deepEqual(rows, Array.from({ length: 5 }, () => ({
      effect: 'DENY', scope: 'UNIT', resource_id: 10, same_date: true,
    })));
    assert.equal((await db.query('SELECT count(*)::int AS n FROM asu.profile_permissions')).rows[0].n, 5);
    assert.equal((await db.query('SELECT count(*)::int AS n FROM asu.schema_bootstrap')).rows[0].n, 1);
    await db.exec(`
      INSERT INTO asu.user_permission_overrides (user_access, permission, effect)
      SELECT 2, id, 'GRANT' FROM asu.permissions WHERE code = 'calendar.create';
    `);
  } finally {
    await db.close();
  }
});
