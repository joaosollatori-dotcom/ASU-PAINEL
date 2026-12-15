import { test, before } from 'node:test';
import { Hono } from 'hono';
import type { AppEnv } from '../src/types';
import { academics } from '../src/routes/academics';
import { HttpError } from '../src/lib/errors';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { sql, type Database } from '../src/db/client';
import { createYear, createClass, createSubject, calendars, saveCalendar, schedules, saveSchedule, generateScheduledLessons, scheduledLessons } from '../src/services/academic';
import { createStudent } from '../src/services/students';
import { create as createEnrollment } from '../src/services/enrollments';
import { createPerson } from '../src/services/people';
import { createUnit } from '../src/services/network';
import {
  create as createPlan,
  update as updatePlan,
  submit,
  startReview,
  approve,
  returnForChanges,
  versions as planVersions,
  reviews as planReviews,
  comment as commentPlan,
  copy as copyPlan,
  queue as reviewQueue,
} from '../src/services/lesson-plans';
import { create as createLessonMaterial, materialFile } from '../src/services/lesson-materials';
import { create as createRecord, list as listRecords, addHomework, addOccurrence } from '../src/services/lesson-records';
import { contextFor, permissionsFor, profileCodesFor, profiles, updateAccess } from '../src/auth/access-service';
import { scopeFor, canAccessResource } from '../src/auth/authorization';
import { portal } from '../src/services/portal';
import { insights } from '../src/services/intelligence';
import type { AuthContext } from '../src/auth/context';

const root = path.join(import.meta.dirname, '..');
let db: Database;
let pglite: PGlite;
let unitA: number;
let unitB: number;
let yearA: number;
let classA: number;
let classB: number;
let teacher: number;
let subjectB: number;

const planTexts = {
  objective: 'Objetivo da aula',
  bnccSkills: ['EF05MA03'],
  methodology: 'Metodologia',
  activities: 'Atividades',
  provocation: 'Pergunta provocadora',
  referencesText: 'Referências e materiais',
  warmup: 'Acolhida',
  creation: 'Criação',
  sharing: 'Compartilhamento',
  resources: 'Recursos',
  evaluation: 'Avaliação',
  notes: 'Observações',
};
let student: number;
let subjectA: number;

function wrap(base: any): Database {
  return {
    execute: async (statement: any) => {
      const result: any = await base.execute(statement);
      return result?.rows ?? result;
    },
    transaction: async (fn: any) => base.transaction((tx: any) => fn(wrap(tx))),
  } as unknown as Database;
}

async function accessUser(name: string, profileCode: string, unit: number, person: number | null = null): Promise<AuthContext> {
  const userId = crypto.randomUUID();
  await pglite.query('INSERT INTO auth.users(id) VALUES($1)', [userId]);
  const app = await pglite.query<{ id: number }>("INSERT INTO app_users(user_id, display_name) VALUES($1,$2) RETURNING id", [userId, name]);
  const profile = await pglite.query<{ id: number }>('SELECT id FROM access_profiles WHERE code=$1', [profileCode]);
  const scope = profileCode === 'NETWORK_ADMIN' ? 'NETWORK' : profileCode === 'TEACHER' ? 'CLASS' : profileCode === 'STUDENT' ? 'OWN' : 'UNIT';
  await pglite.query(
    "INSERT INTO user_access(user_id, app_user, profile, unit, active, status, scope) VALUES($1,$2,$3,$4,true,'ACTIVE',$5)",
    [userId, app.rows[0].id, profile.rows[0].id, unit, scope],
  );
  if (person != null) {
    await pglite.query('INSERT INTO user_people(app_user, person, unit) VALUES($1,$2,$3)', [app.rows[0].id, person, unit]);
  }
  const context = await contextFor(db, userId, `${name.toLocaleLowerCase('pt-BR').replace(/\s+/g, '.')}@teste.local`);
  assert.ok(context);
  context.unitId = unit;
  context.permissions = await permissionsFor(db, context.appUserId, unit);
  context.profileCodes = await profileCodesFor(db, context.appUserId, unit);
  return context;
}

before(async () => {
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);');
  for (const file of fs.readdirSync(path.join(root, 'supabase/migrations')).sort()) {
    await pglite.exec(`BEGIN;${fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')};COMMIT;`);
  }
  await pglite.exec('SET search_path TO asu');
  db = wrap(drizzle(pglite));

  const a = await createUnit(db, 'Escola Arquitetura A', '', '');
  const b = await createUnit(db, 'Escola Arquitetura B', '', '');
  unitA = a.id;
  unitB = b.id;
  const y = await createYear(db, unitA, { name: '2026', minGrade: 6, minAttendance: 75 });
  yearA = y.id;
  const c1 = await createClass(db, unitA, { year: yearA, name: 'Esmeralda A', shift: 'Manhã', capacity: 30, evaluationMode: 'Notas' });
  const c2 = await createClass(db, unitA, { year: yearA, name: 'Esmeralda B', shift: 'Manhã', capacity: 30, evaluationMode: 'Notas' });
  classA = c1.id;
  classB = c2.id;
  const professor = await createPerson(db, unitA, { category: 'Professor', name: 'Professora Arquitetura', email: 'prof.arq@teste.local', birth: '1990-01-01' });
  teacher = professor.id;
  const subject = await createSubject(db, unitA, { schoolClass: classA, name: 'Matemática', teacher, evaluationMode: 'Notas' });
  subjectA = subject.id;
  subjectB = (await createSubject(db, unitA, { schoolClass: classB, name: 'Matemática', evaluationMode: 'Notas' })).id;
  const aluno = await createStudent(db, unitA, { name: 'Aluno Arquitetura', birth: '2010-01-01', mother: { name: 'Mãe Arquitetura', phone: '11999998888' } });
  student = aluno.student.id;
  await createEnrollment(db, unitA, student, classA, 'Teste de arquitetura');
});

test('estrutura acadêmica: calendário, horários e aulas programadas', async () => {
  await saveCalendar(db, unitA, {
    year: yearA,
    name: 'Calendário 2026',
    startsOn: '2026-02-01',
    endsOn: '2026-12-15',
    events: [{ date: '2026-03-10', title: 'Reunião pedagógica', type: 'REUNIAO' }],
  });
  const calendar = (await calendars(db, unitA, yearA))[0];
  assert.equal(calendar.events.length, 1);

  await saveSchedule(db, unitA, {
    classId: classA,
    subjectId: subjectA,
    weekday: 1,
    startsAt: '08:00',
    endsAt: '09:00',
    room: 'Sala 1',
  });
  assert.equal((await schedules(db, unitA, classA)).length, 1);

  const generated = await generateScheduledLessons(db, unitA, classA, '2026-03-02', '2026-03-15');
  assert.equal(generated.length, 2);
  assert.equal(generated[0].subjectId, subjectA);
  assert.equal((await generateScheduledLessons(db, unitA, classA, '2026-03-02', '2026-03-15')).length, 2);

  const agenda = await scheduledLessons(db, unitA, { teacherId: teacher, from: '2026-03-02', to: '2026-03-15' });
  assert.equal(agenda.length, 2);
});

test('secretaria e direção contam as matrículas ativas e as pendências da mesma unidade', async () => {
  const secretary = await portal(db, await accessUser('Secretaria Contadores', 'SECRETARY', unitA), unitA);
  const director = await portal(db, await accessUser('Direção Contadores', 'UNIT_DIRECTOR', unitA), unitA);
  const noEnrollment = await portal(db, await accessUser('Secretaria Unidade B', 'SECRETARY', unitB), unitB);
  assert.equal(secretary.counts?.activeEnrollments, 1);
  assert.equal(director.counts?.activeEnrollments, 1);
  assert.equal(director.counts?.students, 1);
  assert.equal(secretary.counts?.pendingDocuments, 1);
  assert.equal((await insights(db, unitA)).find(item => item.key === 'documents')?.count, secretary.counts?.pendingDocuments);
  assert.equal(noEnrollment.counts?.activeEnrollments, 0);
  assert.equal(noEnrollment.counts?.pendingDocuments, 0);
});

test('planejamento multinível, versões e fluxo de aprovação', async () => {
  const basePlan = { ...planTexts, classId: classA, subjectId: subjectA, teacherId: teacher, scheduledOn: '2026-03-02' };
  const annual = await createPlan(db, unitA, {
    ...basePlan,
    title: 'Planejamento anual',
    level: 'ANNUAL',
    referenceStart: '2026-02-01',
    referenceEnd: '2026-12-15',
  });
  const byPeriod = await createPlan(db, unitA, {
    ...basePlan,
    title: 'Planejamento do 1º bimestre',
    level: 'PERIOD',
    parentId: annual.id,
    referenceStart: '2026-02-01',
    referenceEnd: '2026-04-30',
  });
  const monthly = await createPlan(db, unitA, {
    ...basePlan,
    title: 'Planejamento de março',
    level: 'MONTHLY',
    parentId: byPeriod.id,
    referenceStart: '2026-03-01',
    referenceEnd: '2026-03-31',
  });
  const weekly = await createPlan(db, unitA, {
    ...basePlan,
    title: 'Semana de 2 a 6 de março',
    level: 'WEEKLY',
    parentId: monthly.id,
    referenceStart: '2026-03-02',
    referenceEnd: '2026-03-06',
  });
  const lesson = await createPlan(db, unitA, {
    ...basePlan,
    title: 'Aula de frações',
    level: 'LESSON',
    parentId: weekly.id,
    referenceStart: '2026-03-02',
    referenceEnd: '2026-03-06',
    methodology: 'Resolução de problemas',
    activities: 'Jogo de frações',
  });
  assert.equal(lesson.parentId, weekly.id);
  assert.deepEqual(lesson.bnccSkills, ['EF05MA03']);

  assert.equal((await submit(db, unitA, lesson.id)).status, 'ENVIADO');
  assert.equal((await startReview(db, unitA, lesson.id)).status, 'EM_ANALISE');
  const director = await accessUser('Direção Revisão', 'UNIT_DIRECTOR', unitA);
  const pending = await portal(db, director, unitA);
  assert.equal(pending.counts?.pendingPlans, 1);
  assert.equal(pending.pendingPlans?.length, 1);
  const approved = await approve(db, unitA, lesson.id, 'Planejamento adequado.');
  assert.equal((await portal(db, director, unitA)).counts?.approvedPlans, 1);
  assert.equal(approved.status, 'APROVADO');
  assert.equal(approved.approvedVersion, 1);
  assert.equal((await planVersions(db, unitA, lesson.id)).length, 1);

  const revised = await updatePlan(db, unitA, lesson.id, {
    ...basePlan,
    title: 'Aula de frações revisada',
    level: 'LESSON',
    parentId: weekly.id,
    referenceStart: '2026-03-02',
    referenceEnd: '2026-03-06',
    bnccSkills: ['EF05MA03', 'EF05MA04'],
    objective: 'Comparar frações.',
  });
  assert.equal(revised.status, 'RASCUNHO');
  assert.equal(revised.currentVersion, 2);
  assert.equal(revised.approvedVersion, 1);
  assert.equal((await planVersions(db, unitA, lesson.id)).length, 2);

  await submit(db, unitA, lesson.id);
  await startReview(db, unitA, lesson.id);
  const returned = await returnForChanges(db, unitA, lesson.id, 'Ajuste os objetivos.');
  assert.equal(returned.status, 'DEVOLVIDO');
  const afterReturn = await portal(db, director, unitA);
  assert.equal(afterReturn.counts?.pendingPlans, 0);
  assert.equal(afterReturn.pendingPlans?.length, 0);
  assert.equal((await planReviews(db, unitA, lesson.id)).at(-1)?.comment, 'Ajuste os objetivos.');
  await commentPlan(db, unitA, lesson.id, 'Comentário da coordenação.');
  assert.equal((await planReviews(db, unitA, lesson.id)).at(-1)?.action, 'COMMENT');

  const copied = await copyPlan(db, unitA, lesson.id, { title: 'Cópia da aula', classId: classB, subjectId: subjectB });
  assert.match(copied.title, /Cópia da aula/);
  assert.equal(copied.status, 'RASCUNHO');
  assert.equal(copied.classId, classB);

  await submit(db, unitA, lesson.id);
  const queue = await reviewQueue(db, unitA, { status: 'ENVIADO' });
  assert.ok(queue.some((item) => item.id === lesson.id));
});

test('materiais didáticos: cadastro e vínculo com o planejamento', async () => {
  const material = await createLessonMaterial(db, unitA, {
    source: 'Vídeo sobre frações',
    author: 'Professora Arquitetura',
    youtubeUrl: 'https://youtu.be/exemplo',
  }, [], null);
  assert.equal(material.source, 'Vídeo sobre frações');
  assert.equal(material.author, 'Professora Arquitetura');
  assert.equal(material.files.length, 0);

  const file = new File([new Uint8Array([1, 2, 3])], 'material.txt', { type: 'text/plain' });
  const withFile = await createLessonMaterial(db, unitA, { source: 'Material com arquivo' }, [file], null);
  assert.equal(withFile.files.length, 1);
  assert.equal(withFile.files[0].fileName, 'material.txt');
  const content = await materialFile(db, unitA, withFile.id, withFile.files[0].id);
  assert.deepEqual([...content.content], [1, 2, 3]);

  const plan = await createPlan(db, unitA, {
    ...planTexts,
    title: 'Aula com materiais',
    level: 'LESSON',
    classId: classA,
    subjectId: subjectA,
    teacherId: teacher,
    scheduledOn: '2026-03-02',
    materialIds: [material.id],
  });
  assert.deepEqual(plan.materialIds, [material.id]);

  const updated = await updatePlan(db, unitA, plan.id, {
    ...planTexts,
    title: plan.title,
    level: 'LESSON',
    classId: classA,
    subjectId: subjectA,
    teacherId: teacher,
    scheduledOn: '2026-03-02',
    materialIds: [],
  });
  assert.deepEqual(updated.materialIds, []);
});

test('diário realizado: registro, atividades e ocorrências', async () => {
  const plan = await createPlan(db, unitA, {
    ...planTexts,
    title: 'Aula para registro',
    level: 'LESSON',
    classId: classA,
    subjectId: subjectA,
    teacherId: teacher,
    scheduledOn: '2026-03-09',
    referenceStart: '2026-03-09',
    referenceEnd: '2026-03-09',
  });
  const record = await createRecord(db, unitA, {
    planId: plan.id,
    classId: classA,
    subjectId: subjectA,
    teacherId: teacher,
    date: '2026-03-09',
    content: 'Frações equivalentes.',
    activities: 'Atividade em duplas.',
    homework: 'Ler o capítulo 3.',
    occurrences: 'Turma participativa.',
  });
  assert.equal(record.planId, plan.id);
  const homework = await addHomework(db, unitA, record.id, { title: 'Exercícios', description: 'Páginas 20 a 22', dueOn: '2026-03-16' });
  assert.equal(homework.title, 'Exercícios');
  const occurrence = await addOccurrence(db, unitA, record.id, { studentId: student, description: 'Chegou atrasado.', severity: 'BAIXA' });
  assert.equal(occurrence.studentId, student);

  const list = await listRecords(db, unitA, { classId: classA });
  assert.equal(list[0].homework.length, 1);
  assert.equal(list[0].occurrences.length, 1);
});

test('autorização: escopos, turmas, alunos e isolamento entre unidades', async () => {
  const teacherCtx = await accessUser('Professor Escopo', 'TEACHER', unitA, teacher);
  assert.equal(await scopeFor(db, teacherCtx.appUserId, unitA), 'CLASS');
  assert.equal(await canAccessResource(db, teacherCtx, 'lessons.manage', { unit: unitA, classId: classA, teacherId: teacher }), true);
  assert.equal(await canAccessResource(db, teacherCtx, 'lessons.manage', { unit: unitA, classId: classB, teacherId: teacher }), false);
  assert.equal(await canAccessResource(db, teacherCtx, 'users.manage', { unit: unitA, classId: classA }), false);

  const studentCtx = await accessUser('Aluno Escopo', 'STUDENT', unitA, student);
  assert.equal(await scopeFor(db, studentCtx.appUserId, unitA), 'OWN');
  assert.equal(await canAccessResource(db, studentCtx, 'grades.read', { unit: unitA, studentId: student }), true);
  assert.equal(await canAccessResource(db, studentCtx, 'grades.read', { unit: unitA, studentId: 999999 }), false);

  const directorCtx = await accessUser('Diretor Escopo', 'UNIT_DIRECTOR', unitA);
  assert.equal(await scopeFor(db, directorCtx.appUserId, unitA), 'UNIT');
  assert.equal(await canAccessResource(db, directorCtx, 'lessons.manage', { unit: unitA, classId: classB }), true);
  assert.equal(await canAccessResource(db, directorCtx, 'lessons.manage', { unit: unitB, classId: classB }), false);

  const adminCtx = await accessUser('Admin Escopo', 'NETWORK_ADMIN', unitA);
  assert.equal(await scopeFor(db, adminCtx.appUserId, unitA), 'NETWORK');
  assert.equal(await canAccessResource(db, adminCtx, 'lessons.manage', { unit: unitB }), true);

  const directorProfile = (await profiles(db, adminCtx)).find((entry) => entry.code === 'UNIT_DIRECTOR')!;
  await assert.rejects(
    updateAccess({ get: () => '' } as any, db, directorCtx, Number(directorCtx.appUserId), {
      unit: unitA,
      profileId: directorProfile.id,
      active: true,
    }),
    /próprio acesso/i,
  );
});

test('portais por categoria entregam apenas o contexto autorizado', async () => {
  const studentCtx = await accessUser('Aluno Portal', 'STUDENT', unitA, student);
  const studentView = await portal(db, studentCtx, unitA);
  assert.equal(studentView.kind, 'STUDENT');
  assert.equal(studentView.student.id, student);
  assert.ok(studentView.subjects.some((item: any) => item.id === subjectA));

  const teacherCtx = await accessUser('Professor Portal', 'TEACHER', unitA, teacher);
  const teacherView = await portal(db, teacherCtx, unitA);
  assert.equal(teacherView.kind, 'TEACHER');
  assert.ok(teacherView.agenda.length >= 2);
  assert.ok(teacherView.agenda.some((item: any) => item.classId === classA && item.subjectId === subjectA));
  assert.ok(teacherView.classes.some((item: any) => item.id === classA));
});

test('portal da coordenação pedagógica preserva a visão de direção em perfis combinados', async () => {
  const director = await accessUser('Base do Portal Pedagógico', 'UNIT_DIRECTOR', unitA);
  for (const codes of [['PEDAGOGICAL'], ['PEDAGOGICAL', 'TEACHER']]) {
    const view = await portal(db, { ...director, profileCodes: new Set(codes) }, unitA);
    assert.equal(view.kind, 'UNIT_DIRECTOR');
    assert.equal(typeof view.counts?.pendingPlans, 'number');
  }
});

test('pendências do diário contam cada turma, matéria e dia sem registro uma vez', async () => {
  const context = await accessUser('Professor Diário Pendente', 'TEACHER', unitA, teacher);
  const before = await portal(db, context, unitA);
  assert.equal(typeof before.counts?.overdueDiaries, 'number');
  await pglite.query(`
    INSERT INTO scheduled_lessons (unit, class, subject, teacher, lesson_date, starts_at, status) VALUES
      ($1,$2,$3,$4,'2000-01-01','08:00','PLANEJADA'),
      ($1,$2,$3,$4,'2000-01-01','09:00','REALIZADA'),
      ($1,$2,$3,$4,'2000-01-02','08:00','CANCELADA'),
      ($1,$2,$3,$4,'2099-01-01','08:00','PLANEJADA'),
      ($1,$2,$3,NULL,'2000-01-03','08:00','PLANEJADA')
  `, [unitA, classA, subjectA, teacher]);
  const pending = await portal(db, context, unitA);
  assert.equal(pending.counts?.overdueDiaries, Number(before.counts?.overdueDiaries) + 1);
  await pglite.query(`
    INSERT INTO diary_days (unit, class, subject, lesson_date, had_class)
    VALUES ($1,$2,$3,'2000-01-01',false)
  `, [unitA, classA, subjectA]);
  const recorded = await portal(db, context, unitA);
  assert.equal(recorded.counts?.overdueDiaries, before.counts?.overdueDiaries);
  const restricted = await portal(db, { ...context, permissions: new Set(['lessons.read']) }, unitA);
  assert.equal(restricted.counts?.overdueDiaries, undefined);
  const unlinked = await accessUser('Professor sem vínculo para o diário', 'TEACHER', unitA);
  const unlinkedView = await portal(db, unlinked, unitA);
  assert.equal(unlinkedView.counts?.overdueDiaries, 0);
  const restrictedUnlinked = await portal(db, { ...unlinked, permissions: new Set(['lessons.read']) }, unitA);
  assert.equal(restrictedUnlinked.counts?.overdueDiaries, undefined);
});

test('portal administrativo consulta o histórico de auditoria', async () => {
  const adminCtx = await accessUser('Admin Portal', 'NETWORK_ADMIN', unitA);
  const view = await portal(db, adminCtx, unitA);
  assert.equal(view.kind, 'NETWORK_ADMIN');
  assert.equal(typeof view.counts?.auditEvents, 'number');
});


test('permissões de calendário separam criação, autoria e exclusão', async () => {
  const author = await accessUser('Autor Calendário', 'TEACHER', unitA);
  const director = await accessUser('Diretor Calendário', 'UNIT_DIRECTOR', unitA);
  const codes = ['calendar.create', 'calendar.update.own', 'calendar.delete.own'];
  await pglite.query(`
    INSERT INTO user_permission_overrides(user_access,permission,effect,scope)
    SELECT ua.id,p.id,'GRANT','UNIT' FROM user_access ua CROSS JOIN permissions p
    WHERE ua.user_id=$1 AND p.code=ANY($2::text[])
  `, [author.userId, codes]);
  for (const code of codes) author.permissions.add(code);
  const app = new Hono<AppEnv>();
  app.use('*', async (c, next) => {
    c.set('db', db);
    c.set('auth', c.req.header('X-Test-Actor') === 'director' ? director : author);
    await next();
  });
  app.onError((error, c) => {
    if (error instanceof HttpError) return c.json({ message: error.message }, error.status);
    throw error;
  });
  app.route('/', academics);
  const path = `/api/v1/units/${unitA}/academic/calendars`;
  const call = (method: string, id?: number, data?: { year: number; name: string }, actor = 'author') =>
    app.request(id == null ? path : `${path}/${id}`, {
      method, headers: { 'X-Test-Actor': actor, 'Content-Type': 'application/json' },
      body: data ? JSON.stringify(data) : undefined,
    });

  const own = { year: yearA, name: 'Calendário do autor' };
  const other = { year: yearA, name: 'Calendário da direção' };
  const ownResponse = await call('POST', undefined, own);
  const otherResponse = await call('POST', undefined, other, 'director');
  assert.equal(ownResponse.status, 201);
  assert.equal(otherResponse.status, 201);
  const { id: ownId } = await ownResponse.json() as { id: number };
  const { id: otherId } = await otherResponse.json() as { id: number };
  const response = await call('GET');
  const list = await response.json() as {id: number; canEdit: boolean; canDelete: boolean}[];
  assert.equal(list.find(item => item.id === ownId)?.canEdit, true);
  assert.equal(list.find(item => item.id === otherId)?.canEdit, false);
  assert.equal(list.find(item => item.id === otherId)?.canDelete, false);
  assert.equal((await call('POST', undefined, other)).status, 422);
  assert.equal((await call('PUT', otherId, { ...other, name: 'Alteração indevida' })).status, 404);
  assert.equal((await call('DELETE', otherId)).status, 404);
  assert.equal((await call('PUT', ownId, { ...own, name: 'Calendário editado' })).status, 200);
  assert.equal((await call('DELETE', ownId)).status, 204);
  assert.equal((await call('DELETE', otherId, undefined, 'director')).status, 204);
});
