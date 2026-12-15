import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { sql, type Database } from '../src/db/client';
import { createYear, createClass, createSubject, deleteSubject, updateClass, classes, subjects, saveCalendar, updateCalendar, removeCalendar, saveSchedule, updateSchedule, removeSchedule } from '../src/services/academic';
import { createStudent, requireStudent, search as searchStudents, stars, updateStudent } from '../src/services/students';
import { closeYear, create as createEnrollment, list as listEnrollments, recordHistory, reenroll, reportPdf, transferClass, transferUnit, undoReenrollment } from '../src/services/enrollments';
import { diary, results, saveDiary } from '../src/services/grades';
import { createItem, items, move, removeMovement, updateMovement } from '../src/services/stock';
import { deleteDocument, deleteUniform, documents, documentsOverview, replaceFile, requestUniform, swapUniform, uniforms, updateUniformStatus, upload, versions } from '../src/services/student-operations';
import { addApplicationDocument, acceptInvitation, convertApplication, createApplication, createInvitation, createPhase, phases, preEnroll, saveSettings, updateApplicationStatus } from '../src/services/enrollment-operations';
import { create as createEvent, list as listEvents } from '../src/services/events';
import { create as createGallery, list as listGallery } from '../src/services/gallery';
import { addAttachment, attachmentFile, attachments, create as createLessonPlan, get as getLessonPlan, list as listLessonPlans, removeAttachment, type LessonPlanInput } from '../src/services/lesson-plans';
import { addOccurrence, create as createLessonRecord, get as getLessonRecord, removeOccurrence, updateOccurrence } from '../src/services/lesson-records';
import { insights } from '../src/services/intelligence';
import { createUnit, dashboard } from '../src/services/network';
import { contextFor, users, profiles, permissionCatalog, auditLog, invitations, profilePermissions, userPermissions, me, ownSessions, revokeOwnSession, createSession, requestAccess, createInvitation as createAccessInvitation } from '../src/auth/access-service';
import type { AppConfig } from '../src/env';
import { addRoles, changeRole, createPerson, roles, search as searchPeople, updatePerson } from '../src/services/people';
import { developmentContext } from '../src/auth/context';
import { createRequiredDocument, expectations, expectationsOverview, requiredDocuments, saveExpectation } from '../src/services/student-operations';
import { AccessDeniedError, BusinessError, checkConstraintMessage, NotFoundError, ValidationError, unwrapDatabaseError, withResolution } from '../src/lib/errors';
import { eventInputSchema, lessonPlanInputSchema, parseValue } from '../src/lib/validation';

const root = path.join(import.meta.dirname, '..');
let db: Database;
let pglite: PGlite;

function wrap(base: any): Database {
  return {
    execute: async (statement: any) => {
      const result: any = await base.execute(statement);
      return result?.rows ?? result;
    },
    transaction: async (fn: any) => base.transaction((tx: any) => fn(wrap(tx))),
  } as unknown as Database;
}

async function planInput(unit: number, extra: Partial<LessonPlanInput> = {}): Promise<LessonPlanInput> {
  const teacher = await createPerson(db, unit, { category: 'Professor', name: `Educador ${crypto.randomUUID()}`, birth: '1990-01-01' });
  return {
    title: 'Planejamento de teste',
    level: 'LESSON',
    teacherId: teacher.id,
    scheduledOn: '2026-03-02',
    objective: 'Objetivo',
    bnccSkills: ['EF05MA03'],
    methodology: 'Metodologia',
    activities: 'Atividades',
    provocation: 'Provocação',
    referencesText: 'Referências',
    warmup: 'Acolhida',
    creation: 'Criação',
    sharing: 'Compartilhamento',
    resources: 'Recursos',
    evaluation: 'Avaliação',
    notes: 'Observações',
    ...extra,
  };
}

before(async () => {
  pglite = new PGlite();
  await pglite.exec('CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);');
  for (const file of fs.readdirSync(path.join(root, 'supabase/migrations')).sort()) {
    await pglite.exec(`BEGIN;${fs.readFileSync(path.join(root, 'supabase/migrations', file), 'utf8')};COMMIT;`);
  }
  await pglite.exec('SET search_path TO asu');
  db = wrap(drizzle(pglite));
});

test('ano, turma, disciplina e aluno', async () => {
  const year = await createYear(db, 1, { name: '2031', minGrade: 6, minAttendance: 75 });
  const schoolClass = await createClass(db, 1, { year: year.id, name: 'Grupo A', course: 'Matemática', shift: 'Tarde', capacity: 10, evaluationMode: 'Notas' });
  const subject = await createSubject(db, 1, { schoolClass: schoolClass.id, name: 'Matemática' });
  assert.equal(subject.evaluationMode, 'Notas');
  assert.equal((await classes(db, 1)).length >= 1, true);
  assert.equal((await subjects(db, 1, schoolClass.id)).length, 1);
  const esmeralda = await createClass(db, 1, { year: year.id, name: 'Esmeralda', shift: 'Tarde', capacity: 10, variations: ['A', 'B'] });
  assert.equal(esmeralda.groupName, 'Esmeralda');
  assert.deepEqual(
    (await classes(db, 1)).filter((entry) => entry.groupName === 'Esmeralda').map((entry) => entry.section),
    ['A', 'B'],
  );
  const detail = await createStudent(db, 1, {
    name: 'Ana Teste',
    birth: '2014-05-10',
    cpf: '52998224725',
    mother: { name: 'Maria Teste', phone: '11999999999' },
  });
  assert.equal(detail.student.name, 'Ana Teste');
  assert.equal(detail.guardians.length, 1);
  assert.equal((await searchStudents(db, 1, 'Ana')).length, 1);
  const rating = await stars(db, 1, detail.student.id);
  assert.equal(rating.stars, 0);
});

test('matrícula, diário diário e resultado', async () => {
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  const subject = (await subjects(db, 1, schoolClass.id))[0];
  const student = (await searchStudents(db, 1, 'Ana'))[0];
  const enrollment = await createEnrollment(db, 1, student.id, schoolClass.id, 'Presencial');
  assert.equal(enrollment.status, 'Ativa');
  assert.equal((await listEnrollments(db, 1, '')).length, 1);
  await saveDiary(db, 1, schoolClass.id, subject.id, '2031-03-01', true, [
    { enrollment: enrollment.id, grade: 9, attendance: 'P' },
  ]);
  const saved = await diary(db, 1, schoolClass.id, subject.id, '2031-03-01');
  assert.equal(saved.hadClass, true);
  assert.equal(saved.students[0].grade, 9);
  assert.equal(saved.students[0].attendance, 'P');
  await saveDiary(db, 1, schoolClass.id, subject.id, '2031-03-02', false, []);
  const empty = await diary(db, 1, schoolClass.id, subject.id, '2031-03-02');
  assert.equal(empty.hadClass, false);
  assert.equal(empty.students[0].grade, null);
  const approved = await results(db, 1, schoolClass.id);
  assert.equal(approved[0].status, 'Aprovado');
  await assert.rejects(
    () => saveDiary(db, 1, schoolClass.id, subject.id, '2031-03-03', true, []),
    /Preencha todos os alunos/,
  );
  await saveDiary(db, 1, schoolClass.id, subject.id, '2031-03-04', true, [
    { enrollment: enrollment.id, grade: null, attendance: 'F' },
  ]);
  const absent = await diary(db, 1, schoolClass.id, subject.id, '2031-03-04');
  assert.equal(absent.students[0].attendance, 'F');
  assert.equal(absent.students[0].grade, null);
});

test('estoque com saldo e distribuição', async () => {
  const item = await createItem(db, 1, 'Arroz', 'AR', 'kg', ['P', 'M', 'G']);
  assert.deepEqual(item.variations, ['P', 'M', 'G']);
  assert.equal(item.audience, 'Para alunos');
  const internal = await createItem(db, 1, 'Papel', 'PAP', 'un', [], 'Uso interno');
  assert.equal(internal.audience, 'Uso interno');
  await assert.rejects(
    () => createItem(db, 1, 'Inválido', 'INV', 'un', [], 'Outro'),
    /Destinação do material inválida/,
  );
  await move(db, 1, { item: item.id, direction: 'Entrada', quantity: 10 });
  await move(db, 1, { item: item.id, direction: 'Saída', quantity: 2.5 });
  assert.equal((await items(db, 1)).find((entry) => entry.id === item.id)!.balance, 7.5);
  await assert.rejects(move(db, 1, { item: item.id, direction: 'Saída', quantity: 100 }));
});

test('movimentação de estoque pode ser editada e excluída com saldo consistente', async () => {
  const item = await createItem(db, 1, 'Arroz', 'ARR', 'kg');
  const entry = await move(db, 1, { item: item.id, direction: 'Entrada', quantity: 10 });
  const out = await move(db, 1, { item: item.id, direction: 'Saída', quantity: 4, note: 'Original' });
  const balance = async () => (await items(db, 1)).find((entry) => entry.id === item.id)!.balance;
  assert.equal(await balance(), 6);
  const updated = await updateMovement(db, 1, out.id, { item: item.id, direction: 'Saída', quantity: 1, note: 'Corrigido' });
  assert.equal(updated.note, 'Corrigido');
  assert.equal(updated.delta, -1);
  assert.equal(await balance(), 9);
  await assert.rejects(
    () => updateMovement(db, 1, out.id, { item: item.id, direction: 'Entrada', quantity: 1, purpose: 'Distribuição', recipientType: 'Pessoa' }),
    /Distribuição exige saída/,
  );
  await removeMovement(db, 1, out.id);
  assert.equal(await balance(), 10);
  await move(db, 1, { item: item.id, direction: 'Saída', quantity: 8 });
  assert.equal(await balance(), 2);
  await assert.rejects(() => removeMovement(db, 1, entry.id), /saldo do material negativo/);
  await assert.rejects(
    () => updateMovement(db, 1, entry.id + 9999, { item: item.id, direction: 'Entrada', quantity: 1 }),
    /não encontrada/,
  );
  const last = await move(db, 1, { item: item.id, direction: 'Saída', quantity: 0.5 });
  assert.equal(await balance(), 1.5);
  await removeMovement(db, 1, last.id);
  assert.equal(await balance(), 2);
});

test('uniforme baixa o estoque ao solicitar e não duplica na entrega', async () => {
  const item = await createItem(db, 1, 'Camiseta', 'CAM', 'un', ['P', 'M', 'G']);
  await move(db, 1, { item: item.id, direction: 'Entrada', quantity: 5 });
  const student = (await searchStudents(db, 1, 'Ana'))[0];
  await assert.rejects(
    () => requestUniform(db, 1, student.id, { item: 'Inexistente', size: 'M', quantity: 1 }),
    /Material não encontrado no estoque/,
  );
  const internal = await createItem(db, 1, 'Papel Uniforme', 'PU', 'un', [], 'Uso interno');
  await move(db, 1, { item: internal.id, direction: 'Entrada', quantity: 2 });
  await assert.rejects(
    () => requestUniform(db, 1, student.id, { item: 'Papel Uniforme', size: 'M', quantity: 1 }),
    /Somente materiais para alunos/,
  );
  const request = await requestUniform(db, 1, student.id, { item: 'camiseta', size: 'M', quantity: 2 });
  assert.equal(request.stockItem, item.id);
  assert.equal((await items(db, 1)).find((entry) => entry.id === item.id)!.balance, 3);
  await updateUniformStatus(db, 1, request.id, { status: 'Entregue' });
  assert.equal((await items(db, 1)).find((entry) => entry.id === item.id)!.balance, 3);
  await updateUniformStatus(db, 1, request.id, { status: 'Devolvido' });
  assert.equal((await items(db, 1)).find((entry) => entry.id === item.id)!.balance, 5);
  const pants = await createItem(db, 1, 'Calça', 'CAL', 'un', ['M', 'G']);
  await move(db, 1, { item: pants.id, direction: 'Entrada', quantity: 4 });
  const second = await requestUniform(db, 1, student.id, { item: 'Camiseta', size: 'M', quantity: 2 });
  const swapped = await swapUniform(db, 1, second.id, { item: 'Calça', size: 'G', quantity: 1 });
  assert.equal(swapped.item, 'Calça');
  assert.equal(swapped.quantity, 1);
  assert.equal((await items(db, 1)).find((entry) => entry.id === item.id)!.balance, 5);
  assert.equal((await items(db, 1)).find((entry) => entry.id === pants.id)!.balance, 3);
  await deleteUniform(db, 1, swapped.id);
  assert.equal((await uniforms(db, 1, student.id)).some((entry) => entry.id === swapped.id), false);
  assert.equal((await items(db, 1)).find((entry) => entry.id === pants.id)!.balance, 4);
});

test('estoque usa a migração de variações sem alterar o schema em requisições', async () => {
  await db.execute(sql`ALTER TABLE stock_items DROP COLUMN variations`);
  try {
    await assert.rejects(items(db, 1), (error) => unwrapDatabaseError(error).code === '42703');
    const { rows } = await pglite.query(`
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = 'asu' AND table_name = 'stock_items' AND column_name = 'variations'
    `);
    assert.equal(rows.length, 0);
  } finally {
    await pglite.exec(fs.readFileSync(path.join(root, 'supabase/migrations/20261130210000_stock_variations.sql'), 'utf8'));
  }
  const item = await createItem(db, 1, 'Com variação', 'CV', 'un', ['P', 'M']);
  assert.deepEqual(item.variations, ['P', 'M']);
});

test('documentos com versionamento', async () => {
  const student = (await searchStudents(db, 1, 'Ana'))[0];
  const file = new File([new Uint8Array([1, 2, 3])], 'rg.pdf', { type: 'application/pdf' });
  const document = await upload(db, 1, student.id, { documentType: 'RG', displayName: 'RG', status: 'Entregue' }, file);
  assert.equal(document.version, 1);
  await replaceFile(db, 1, student.id, document.id, new File([new Uint8Array([4, 5])], 'rg2.pdf', { type: 'application/pdf' }));
  assert.equal((await documents(db, 1, student.id))[0].version, 2);
  assert.equal((await documentsOverview(db, 1)).find((entry) => entry.id === document.id)?.student, student.id);
  assert.equal((await versions(db, 1, student.id, document.id)).length, 1);
  await deleteDocument(db, 1, student.id, document.id);
  assert.equal((await documents(db, 1, student.id)).length, 0);
});

test('inscrição convertida em matrícula e rematrícula por link', async () => {
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  await saveSettings(db, 1, schoolClass.year, { portalEnabled: true, reenrollmentEnabled: true });
  const application = await createApplication(db, 1, {
    year: schoolClass.year,
    kind: 'Nova matrícula',
    student: { name: 'Bruno Teste', birth: '2015-02-02', mother: { name: 'Carla Teste', phone: '11888887777' } },
  });
  assert.equal(application.status, 'Recebida');
  await updateApplicationStatus(db, 1, application.id, 'Deferida', 'ok');
  const enrollment = await convertApplication(db, 1, application.id, schoolClass.id, 'Portal');
  assert.equal(enrollment.studentName, 'Bruno Teste');
  const next = await createYear(db, 1, { name: '2032', minGrade: 6, minAttendance: 75 });
  const target = await createClass(db, 1, { year: next.id, name: 'Grupo B', shift: 'Manhã', capacity: 10, evaluationMode: 'Notas' });
  await saveSettings(db, 1, next.id, { portalEnabled: true, reenrollmentEnabled: true });
  const invitation = await createInvitation(db, 1, enrollment.id, { channel: 'Link', destinationClass: target.id, validDays: 10 });
  const reenrolled = await acceptInvitation(db, invitation.token, target.id);
  assert.equal(reenrolled.year, next.id);
  assert.equal(reenrolled.previous, enrollment.id);
});

test('inscrição rápida aceita dados mínimos e reutiliza aluno existente', async () => {
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  await saveSettings(db, 1, schoolClass.year, { portalEnabled: true, reenrollmentEnabled: true });
  const minimal = await createApplication(db, 1, {
    year: schoolClass.year,
    desiredClass: schoolClass.id,
    kind: 'Nova matrícula',
    student: { name: 'Aluno Mínimo' },
  });
  assert.equal(minimal.birthDate, null);
  assert.equal(minimal.student, null);
  await updateApplicationStatus(db, 1, minimal.id, 'Deferida', 'ok');
  const enrollment = await convertApplication(db, 1, minimal.id, schoolClass.id, 'Portal');
  assert.equal(enrollment.studentName, 'Aluno Mínimo');
  assert.equal((await requireStudent(db, 1, enrollment.student)).student.birth, '');

  const existing = await createStudent(db, 1, { name: 'Aluno Vinculado', birth: '2012-09-10', mother: { name: 'Mãe Vinculada', phone: '11955554444' } });
  const linked = await createApplication(db, 1, {
    year: schoolClass.year,
    kind: 'Nova matrícula',
    studentId: existing.student.id,
    student: { name: existing.student.name, cpf: existing.student.cpf },
  });
  assert.equal(linked.student, existing.student.id);
  assert.equal(linked.studentName, 'Aluno Vinculado');
  assert.equal(linked.guardianName, 'Mãe Vinculada');
});

test('transferência, rematrícula, encerramento e histórico', async () => {
  const year = await createYear(db, 1, { name: '2033', minGrade: 6, minAttendance: 75 });
  const first = await createClass(db, 1, { year: year.id, name: 'Grupo C', shift: 'Tarde', capacity: 10, evaluationMode: 'Notas' });
  const second = await createClass(db, 1, { year: year.id, name: 'Grupo D', shift: 'Tarde', capacity: 10, evaluationMode: 'Notas' });
  const student = await createStudent(db, 1, { name: 'Davi Teste', birth: '2013-04-04', mother: { name: 'Elisa Teste', phone: '11666665555' } });
  const enrollment = await createEnrollment(db, 1, student.student.id, first.id, 'Presencial');
  const moved = await transferClass(db, 1, enrollment.id, second.id);
  assert.equal(moved.schoolClass, second.id);
  const report = await reportPdf(db, 1, '', year.id);
  assert.equal(new TextDecoder().decode(report.slice(0, 4)), '%PDF');
  assert.ok(report.length > 500);
  const next = await createYear(db, 1, { name: '2034', minGrade: 6, minAttendance: 75 });
  const target = await createClass(db, 1, { year: next.id, name: 'Grupo E', shift: 'Manhã', capacity: 10, evaluationMode: 'Notas' });
  const reenrolled = await reenroll(db, 1, enrollment.id, target.id);
  assert.equal(reenrolled.year, next.id);
  const undone = await undoReenrollment(db, 1, reenrolled.id);
  assert.equal(undone.status, 'Cancelada');
  const newcomer = await createStudent(db, 1, { name: 'Eva Teste', birth: '2013-05-05' });
  const history = await recordHistory(db, 1, year.id, second.id, [newcomer.student.id]);
  assert.equal(history.created, 1);
  const closed = await closeYear(db, 1, year.id);
  assert.ok(closed.closed >= 1);

  const unit2 = await createUnit(db, 'ASU Teste', '', '');
  const year2 = await createYear(db, unit2.id, { name: '2033', minGrade: 6, minAttendance: 75 });
  const class2 = await createClass(db, unit2.id, { year: year2.id, name: 'Grupo F', shift: 'Manhã', capacity: 10, evaluationMode: 'Notas' });
  const transferable = await createEnrollment(db, 1, newcomer.student.id, second.id, 'Presencial');
  const transferred = await transferUnit(db, 1, transferable.id, unit2.id, class2.id);
  assert.equal(transferred.unit, unit2.id);
  assert.equal(transferred.studentName, 'Eva Teste');
});

test('fases de matrícula: cria e bloqueia nome ou ordem duplicados', async () => {
  const year = await createYear(db, 1, { name: '2030', minGrade: 6, minAttendance: 75 });
  const created = await createPhase(db, 1, year.id, { name: 'Inscrição', phaseType: 'Cadastro', position: 1, required: true, active: true });
  assert.equal(created.position, 1);
  assert.equal((await phases(db, 1, year.id)).length, 1);
  await assert.rejects(() => createPhase(db, 1, year.id, { name: 'Outra', phaseType: 'Documentos', position: 1 }), /ordem/);
  await assert.rejects(() => createPhase(db, 1, year.id, { name: 'inscrição', phaseType: 'Documentos', position: 2 }), /nome/);
});

test('erros do banco são encontrados dentro de causas encadeadas', () => {
  const error = new Error('Failed query', { cause: { code: '23505', constraint: 'enrollment_phases_unit_year_position_key', message: 'duplicate key' } });
  assert.deepEqual(unwrapDatabaseError(error), { code: '23505', constraint: 'enrollment_phases_unit_year_position_key', message: 'duplicate key' });
  const nested = new Error('Failed query', { cause: { code: '23514', cause: { constraint: 'lesson_plans_level_check', message: 'violates check constraint "lesson_plans_level_check"' } } });
  assert.deepEqual(unwrapDatabaseError(nested), { code: '23514', constraint: 'lesson_plans_level_check', message: 'violates check constraint "lesson_plans_level_check"' });
});

test('violações de check informam o campo e a regra', () => {
  assert.equal(checkConstraintMessage('diary_entries_grade_check'), 'A nota deve estar entre 0 e 10.');
  assert.equal(checkConstraintMessage('classes_capacity_check'), 'A capacidade da turma deve ser maior que zero.');
  assert.equal(checkConstraintMessage('years_min_attendance_check'), 'A frequência mínima deve estar entre 0 e 100.');
  assert.match(checkConstraintMessage('nova_regra_check'), /nova regra/);
});

test('mensagens de erro sem orientação recebem uma dica de resolução', () => {
  assert.match(new BusinessError('A nota deve estar entre 0 e 10.').message, /Corrija o valor indicado/);
  assert.match(new NotFoundError('Horário não encontrado.').message, /Atualize a página/);
  assert.match(new AccessDeniedError('Você não tem permissão para acessar esta turma.').message, /Solicite acesso/);
  assert.equal(new BusinessError('Selecione a turma.').message, 'Selecione a turma.');
  assert.match(new ValidationError({ body: 'JSON inválido.' }).details.body as string, /Revise os dados/);
  assert.equal(withResolution('Tente novamente mais tarde.', 422), 'Tente novamente mais tarde.');
});

test('pré-matrícula de aluno existente', async () => {
  const student = (await searchStudents(db, 1, 'Ana'))[0];
  const application = await preEnroll(db, 1, student.id);
  assert.equal(application.kind, 'Rematrícula');
  assert.equal(application.student, student.id);
});

test('eventos, galeria e planejamento', async () => {
  const event = await createEvent(db, 1, { title: 'Festa', startsAt: '2031-06-01T10:00', status: 'PLANEJADO' });
  assert.ok(event.startsAt);
  assert.equal((await listEvents(db, 1)).length, 1);
  const gallery = await createGallery(db, 1, { title: 'Foto', mediaType: 'IMAGE', eventId: event.id }, new File([new Uint8Array([1])], 'foto.png', { type: 'image/png' }));
  assert.equal(gallery.hasFile, true);
  const video = await createGallery(db, 1, { title: 'Vídeo', mediaType: 'VIDEO', eventId: event.id }, new File([new Uint8Array([2])], 'filme.mp4', { type: 'video/mp4' }));
  assert.equal(video.hasFile, true);
  assert.equal(video.mimeType, 'video/mp4');
  assert.equal((await listGallery(db, 1, event.id)).length, 2);
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  const subject = (await subjects(db, 1, schoolClass.id))[0];
  const plan = await createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, title: 'Plano', referenceStart: '2031-06-01', referenceEnd: '2031-06-30' }));
  assert.equal(plan.title, 'Plano');
  const attachment = await addAttachment(db, 1, plan.id, new File([new Uint8Array([1, 2, 3])], 'plano.pdf', { type: 'application/pdf' }));
  assert.equal(attachment.fileName, 'plano.pdf');
  assert.equal(attachment.sizeBytes, 3);
  assert.equal((await attachments(db, 1, plan.id)).length, 1);
  const downloaded = await attachmentFile(db, 1, plan.id, attachment.id);
  assert.equal(downloaded.fileName, 'plano.pdf');
  assert.deepEqual([...downloaded.content], [1, 2, 3]);
  await removeAttachment(db, 1, plan.id, attachment.id);
  assert.equal((await attachments(db, 1, plan.id)).length, 0);
});

test('painel e insights', async () => {
  const panel = await dashboard(db, null);
  assert.equal(typeof panel.totals, 'object');
  const list = await insights(db, 1);
  assert.ok(Array.isArray(list));
});

test('sessões podem ser encerradas apenas pelo titular e não são reativadas por renovação', async () => {
  const userId = crypto.randomUUID();
  await pglite.query('INSERT INTO auth.users(id) VALUES($1)', [userId]);
  const result = await pglite.query<{ id: number }>("INSERT INTO app_users(user_id, display_name) VALUES($1,'Sessões') RETURNING id", [userId]);
  const owner = { ...developmentContext(), userId, appUserId: Number(result.rows[0].id), dev: false };
  const other = { ...owner, appUserId: owner.appUserId + 1000 };
  const response = { get: () => null, header: () => {} } as any;
  const config = { sessionHours: 24, cookieSameSite: 'Lax', cookieSecure: false } as AppConfig;
  const first = crypto.randomUUID();
  const second = crypto.randomUUID();
  const session = (id: string, version: number) => ({
    accessToken: `e30.${Buffer.from(JSON.stringify({ session_id: id, version })).toString('base64url')}.c2ln`,
    refreshToken: 'test-refresh', userId, email: 'sessoes@asu.local', expiresIn: 3600,
  });
  const firstSession = session(first, 1);
  const secondSession = session(second, 1);
  const renewedSession = session(second, 2);
  response.get = (key: string) => key === 'userAgent' ? 'Browser' : null;
  await createSession(response, db, config, owner, firstSession);
  await createSession(response, db, config, owner, secondSession);
  await createSession(response, db, config, owner, renewedSession, true);
  assert.deepEqual((await ownSessions(db, owner, firstSession.accessToken)).map(item=>[item.id,item.current]), [[first,true],[second,false]]);
  assert.deepEqual(await ownSessions(db, other, secondSession.accessToken), []);
  await assert.rejects(revokeOwnSession(db, other, firstSession.accessToken, second), NotFoundError);
  await assert.rejects(revokeOwnSession(db, owner, firstSession.accessToken, first), NotFoundError);
  await revokeOwnSession(db, owner, firstSession.accessToken, second);
  await assert.rejects(createSession(response, db, config, owner, renewedSession, true), /Sessão encerrada/);
  assert.deepEqual((await ownSessions(db, owner, firstSession.accessToken)).map(item=>item.id), [first]);
});

test('contexto de acesso por usuário', async () => {
  const userId = '00000000-0000-0000-0000-000000000099';
  await pglite.query('INSERT INTO auth.users(id) VALUES($1)', [userId]);
  const appUser = await pglite.query<{ id: number }>("INSERT INTO app_users(user_id, display_name) VALUES($1,'Teste') RETURNING id", [userId]);
  const profile = await pglite.query<{ id: number }>("SELECT id FROM access_profiles WHERE code='NETWORK_ADMIN'");
  await pglite.query("INSERT INTO user_access(user_id, app_user, profile, unit, active, status) VALUES($1,$2,$3,1,true,'ACTIVE')", [userId, appUser.rows[0].id, profile.rows[0].id]);
  const context = await contextFor(db, userId, 'teste@asu.local');
  assert.ok(context);
  assert.equal(context!.networkAdmin, true);
  assert.ok(context!.allowedUnits.includes(1));
  const view = await userPermissions(db, developmentContext(), appUser.rows[0].id, 1);
  assert.equal(view.profileName, 'Administrador do sistema');
  assert.equal(view.editable, false);
  const session = await me(db, context!, null);
  assert.equal(session.selectedUnit, 1);
  assert.ok(session.permissions.length > 0);
  assert.ok(session.profiles.some((profile) => profile.code === 'NETWORK_ADMIN'));
  const request = await requestAccess(
    { get: (key: string) => (key === 'ip' ? '127.0.0.1' : 'teste') } as any,
    db,
    'Solicitante Teste',
    '52998224725',
    'solicitante@asu.local',
    '11955554444',
    '1990-01-01',
    1,
    'Quero participar.',
  );
  assert.match(request.message, /Solicitação enviada/);
});

test('administração de acessos e auditoria', async () => {
  const context = developmentContext();
  const list = await users(db, context);
  assert.ok(list.length >= 1);
  const profileList = await profiles(db, context);
  assert.deepEqual(profileList.map((entry) => entry.name), ['Administrador do sistema', 'Diretor', 'Secretário', 'Professor', 'Aluno']);
  assert.deepEqual(profileList.map((entry) => entry.code), ['NETWORK_ADMIN', 'UNIT_DIRECTOR', 'SECRETARY', 'TEACHER', 'STUDENT']);
  assert.ok((await permissionCatalog(db)).some((entry) => entry.code === 'users.manage'));
  const networkAdmin = profileList.find((entry) => entry.code === 'NETWORK_ADMIN')!;
  assert.ok((await profilePermissions(db, networkAdmin.id)).length > 0);
  assert.ok(Array.isArray(await invitations(db, context)));
  assert.ok(Array.isArray(await auditLog(db, context, 10)));
});

test('pessoas: cadastro, busca, edição e troca de papel', async () => {
  const person = await createPerson(db, 1, { category: 'Funcionário', name: 'Zé Servidor', email: 'ze@asu.local', birth: '2000-01-01' });
  assert.equal((await searchPeople(db, 1, 'Zé', '', '')).length, 1);
  const updated = await updatePerson(db, 1, person.id, { category: 'Funcionário', name: 'Zé Servidor', email: 'ze@asu.local', phone: '1133334444', birth: '2000-01-01' });
  assert.equal(updated.phone, '1133334444');
  assert.ok((await addRoles(db, 1, person.id, ['Voluntário'])).includes('Voluntário'));
  const professor = await changeRole(db, 1, person.id, 'Professor');
  assert.equal(professor.category, 'Professor');
  assert.ok((await roles(db, 1, person.id)).includes('Professor'));
  assert.equal((await searchPeople(db, 1, 'Zé', 'Professor', '')).length, 1);
  const candidate = await createStudent(db, 1, { name: 'Rita Papel', birth: '2012-01-01', mother: { name: 'Mãe Rita', phone: '11911112222' } });
  await assert.rejects(() => changeRole(db, 1, candidate.student.id, 'Professor'), /Aluno ou Fornecedor/);
  const changed = await changeRole(db, 1, candidate.student.id, 'Voluntário');
  assert.equal(changed.category, 'Voluntário');
  assert.equal((await searchStudents(db, 1, 'Rita')).length, 0);
  assert.equal((await searchPeople(db, 1, 'Rita', 'Voluntário', '')).length, 1);
});

test('professor ou educador exige idade mínima de 16 anos', async () => {
  await assert.rejects(() => createPerson(db, 1, { category: 'Professor', name: 'Educador menor', birth: '2011-12-10' }), /pelo menos 16 anos/);
  const person = await createPerson(db, 1, { category: 'Funcionário', name: 'Candidato educador', birth: '2011-12-10' });
  await assert.rejects(() => changeRole(db, 1, person.id, 'Professor'), /pelo menos 16 anos/);
  await assert.rejects(() => addRoles(db, 1, person.id, ['Professor']), /pelo menos 16 anos/);
  const adult = await createPerson(db, 1, { category: 'Funcionário', name: 'Educador maior', birth: '2010-12-09' });
  assert.equal((await changeRole(db, 1, adult.id, 'Professor')).category, 'Professor');
});

test('convite de acesso registra vínculo e auditoria', async () => {
  const context = developmentContext();
  const student = (await searchStudents(db, 1, 'Ana'))[0];
  const profile = (await profiles(db, context)).find((entry) => entry.code === 'SECRETARY')!;
  const config = {
    inviteExpiryDays: 7,
    serviceRoleKey: '',
    supabaseUrl: '',
    anonKey: '',
  } as AppConfig;
  const invitation = await createAccessInvitation({ get: () => '' } as any, db, config, context, {
    personId: student.id,
    unit: 1,
    profileId: profile.id,
    email: 'ana@asu.local',
  });
  assert.equal(invitation.unitId, 1);
  assert.ok(invitation.code);
  assert.ok((await invitations(db, context)).length >= 1);
});

test('exigências documentais', async () => {
  const requirement = await createRequiredDocument(db, 1, { name: 'Certidão', appliesTo: 'Aluno', required: true, active: true });
  const student = (await searchStudents(db, 1, 'Ana'))[0];
  await saveExpectation(db, 1, student.id, { requirement: requirement.id, status: 'Dispensado', notes: 'Justificado' });
  const saved = await expectations(db, 1, student.id);
  assert.equal(saved[0].status, 'Dispensado');
  const overview = await expectationsOverview(db, 1);
  assert.deepEqual(overview.find(entry => entry.student === student.id && entry.requirement === requirement.id),
    { student: student.id, requirement: requirement.id, status: 'Dispensado' });
  assert.equal((await expectationsOverview(db, 2)).some(entry => entry.student === student.id), false);
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  await saveSettings(db, 1, schoolClass.year, { portalEnabled: true, documentsRequiredBeforeApproval: true });
  const application = await createApplication(db, 1, {
    year: schoolClass.year,
    kind: 'Nova matrícula',
    student: { name: 'Caio Teste', birth: '2016-03-03', mother: { name: 'Dora Teste', phone: '11777776666' } },
  });
  await assert.rejects(updateApplicationStatus(db, 1, application.id, 'Deferida', ''));
  for (const required of await requiredDocuments(db, 1)) {
    if (required.required && required.active) {
      await addApplicationDocument(db, 1, application.id, required.name, 'Dispensado', 'Justificado', null);
    }
  }
  const approved = await updateApplicationStatus(db, 1, application.id, 'Deferida', 'Documentos dispensados');
  assert.equal(approved.status, 'Deferida');
  const rejected = await updateApplicationStatus(db, 1, application.id, 'Indeferida', 'Revisão solicitada');
  assert.equal(rejected.status, 'Indeferida');
  const reopened = await updateApplicationStatus(db, 1, application.id, 'Deferida', 'Documentos conferidos');
  assert.equal(reopened.status, 'Deferida');
});


test('seed de uniformes cria cinco solicitações e baixa o estoque', async () => {
  const seed = fs.readFileSync(path.join(root, 'supabase/seeds/uniformes_exemplo.sql'), 'utf8');
  await pglite.exec(seed);
  await pglite.exec(seed);

  const seeded = (await uniforms(db, 1, null)).filter((entry) => entry.notes.startsWith('Seed uniformes #'));
  assert.equal(seeded.length, 5);
  assert.deepEqual(seeded.map((entry) => entry.item).sort(), [
    'Agasalho',
    'Calça',
    'Camiseta',
    'Kit completo',
    'Short',
  ]);
  const stock = await items(db, 1);
  const balances = Object.fromEntries(stock.map((entry) => [entry.code, entry.balance]));
  assert.equal(balances['UNIF-CAM'], 49);
  assert.equal(balances['UNIF-CAL'], 49);
  assert.equal(balances['UNIF-SHO'], 49);
  assert.equal(balances['UNIF-AGA'], 49);
  assert.equal(balances['UNIF-KIT'], 48);
  assert.deepEqual(stock.find((entry) => entry.code === 'UNIF-CAM')?.variations, ['PP', 'P', 'M', 'G', 'GG']);
});

test('validação aceita campos opcionais ausentes', () => {
  const plan = parseValue(lessonPlanInputSchema, { title: 'Plano mínimo' });
  assert.equal(plan.title, 'Plano mínimo');
  assert.equal(plan.status, '');
  assert.deepEqual(plan.bnccSkills, []);
  assert.deepEqual(plan.materialIds, []);
  const event = parseValue(eventInputSchema, { title: 'Evento mínimo' });
  assert.equal(event.status, '');
});

test('as migrações preparam calendário, estoque e ocorrências sem bootstrap', async () => {
  const { rows } = await pglite.query(`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'asu' AND (table_name, column_name) IN (
      ('academic_calendars', 'created_by'), ('stock_items', 'variations'),
      ('stock_items', 'audience'), ('classroom_occurrences', 'kind')
    )
  `);
  assert.equal(rows.length, 4);
  const rls = await pglite.query("SELECT relrowsecurity FROM pg_class WHERE oid = 'asu.lesson_plans'::regclass");
  assert.equal(rls.rows[0].relrowsecurity, false);
});

test('planejamento preenche as colunas legadas e aceita referências opcionais', async () => {
  await pglite.exec(`ALTER TABLE asu.lesson_plans ALTER COLUMN school_class DROP DEFAULT;
    ALTER TABLE asu.lesson_plans ALTER COLUMN period_type DROP DEFAULT;
    ALTER TABLE asu.lesson_plans ALTER COLUMN starts_on DROP DEFAULT;
    ALTER TABLE asu.lesson_plans ALTER COLUMN ends_on DROP DEFAULT;`);
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  const subject = (await subjects(db, 1, schoolClass.id))[0];
  const plan = await createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, level: 'ANNUAL' }));
  assert.equal(plan.title, 'Planejamento de teste');
  assert.equal(plan.schoolClass, schoolClass.id);
  assert.equal(plan.periodType, 'ANNUAL');
  assert.equal(plan.startsOn, '2026-03-02');
  assert.equal(plan.endsOn, '2026-03-02');
  assert.equal(plan.section, schoolClass.section);
  await assert.rejects(
    async () => createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, objective: '' })),
    /Informe o objetivo/,
  );
  await assert.rejects(
    async () => createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, referenceStart: '2026-05-01', referenceEnd: '2026-04-01' })),
    /posterior ao início/,
  );
});

test('planejamento limita habilidades, metodologia, atividades e anexos', async () => {
  const schoolClass = (await classes(db, 1)).find((entry) => entry.name === 'Grupo A')!;
  const subject = (await subjects(db, 1, schoolClass.id))[0];
  await assert.rejects(
    async () => createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, bnccSkills: Array.from({ length: 16 }, (_, index) => `H${index}`) })),
    /15 habilidades/,
  );
  await assert.rejects(
    async () => createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, methodology: Array.from({ length: 6 }, (_, index) => `M${index}`).join('\n') })),
    /5 itens na metodologia/,
  );
  await assert.rejects(
    async () => createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, activities: Array.from({ length: 11 }, (_, index) => `A${index}`).join('\n') })),
    /10 itens nas atividades/,
  );
  const plan = await createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id, provocation: '', evaluation: '' }));
  for (let index = 0; index < 5; index += 1) {
    await addAttachment(db, 1, plan.id, new File([new Uint8Array([index])], `anexo-${index}.txt`, { type: 'text/plain' }));
  }
  await assert.rejects(
    async () => addAttachment(db, 1, plan.id, new File([new Uint8Array([9])], 'excedente.txt', { type: 'text/plain' })),
    /máximo 5 anexos/,
  );
  const smallPlan = await createLessonPlan(db, 1, await planInput(1, { classId: schoolClass.id, subjectId: subject.id }));
  await assert.rejects(
    async () => addAttachment(db, 1, smallPlan.id, { size: 50 * 1024 * 1024 + 1, name: 'grande.pdf', type: 'application/pdf' } as unknown as File),
    /no máximo 50 MB/,
  );
});

test('edição de turma adiciona e remove variações vazias', async () => {
  const year = await createYear(db, 1, { name: '2041', minGrade: 6, minAttendance: 75 });
  await createClass(db, 1, { year: year.id, name: 'Turmalina', variations: ['A', 'B'], shift: 'Tarde', capacity: 20 });
  const first = (await classes(db, 1)).find((item) => item.groupName === 'Turmalina' && item.section === 'A')!;
  await updateClass(db, 1, first.id, {
    year: year.id,
    name: 'Turmalina',
    variations: ['A', 'B', 'C'],
    shift: 'Tarde',
    capacity: 20,
    evaluationMode: 'Notas',
  });
  assert.deepEqual(
    (await classes(db, 1)).filter((item) => item.groupName === 'Turmalina' && item.year === year.id).map((item) => item.section).sort(),
    ['A', 'B', 'C'],
  );
  await updateClass(db, 1, first.id, {
    year: year.id,
    name: 'Turmalina',
    section: 'A',
    variations: ['A', 'B'],
    shift: 'Tarde',
    capacity: 20,
    evaluationMode: 'Notas',
  });
  assert.deepEqual(
    (await classes(db, 1)).filter((item) => item.groupName === 'Turmalina' && item.year === year.id).map((item) => item.section).sort(),
    ['A', 'B'],
  );
  await assert.rejects(
    updateClass(db, 1, first.id, {
      year: year.id,
      name: 'Turmalina',
      section: 'C',
      variations: ['B'],
      shift: 'Tarde',
      capacity: 20,
      evaluationMode: 'Notas',
    }),
    /classe atual deve permanecer/,
  );
});

test('isolamento entre unidades, turmas e classes', async () => {
  const unitA = await createUnit(db, `Isolamento A ${crypto.randomUUID()}`, '', '');
  const unitB = await createUnit(db, `Isolamento B ${crypto.randomUUID()}`, '', '');
  const yearA = await createYear(db, unitA.id, { name: '2041', minGrade: 6, minAttendance: 75 });
  const yearB = await createYear(db, unitB.id, { name: '2041', minGrade: 6, minAttendance: 75 });
  const classA1 = await createClass(db, unitA.id, { year: yearA.id, name: 'Alfa', variations: ['A', 'B'], shift: 'Tarde', capacity: 20 });
  const classA2 = (await classes(db, unitA.id)).find((item) => item.groupName === 'Alfa' && item.section === 'B')!;
  const classB = await createClass(db, unitB.id, { year: yearB.id, name: 'Beta', shift: 'Manhã', capacity: 10 });
  const subjectA1 = await createSubject(db, unitA.id, { schoolClass: classA1.id, name: 'Matemática' });
  await createSubject(db, unitA.id, { schoolClass: classA2.id, name: 'Ciências' });
  const subjectB = await createSubject(db, unitB.id, { schoolClass: classB.id, name: 'História' });

  assert.deepEqual((await classes(db, unitA.id)).map((item) => item.id).sort((a, b) => a - b), [classA1.id, classA2.id].sort((a, b) => a - b));
  assert.ok(!(await classes(db, unitA.id)).some((item) => item.id === classB.id));
  assert.deepEqual((await subjects(db, unitA.id, classA1.id)).map((item) => item.id), [subjectA1.id]);
  await assert.rejects(() => createSubject(db, unitA.id, { schoolClass: classB.id, name: 'Física' }), /Turma não encontrada/);

  const plan = await createLessonPlan(db, unitA.id, await planInput(unitA.id, { classId: classA1.id, subjectId: subjectA1.id }));
  assert.deepEqual((await listLessonPlans(db, unitA.id, { classId: classA1.id })).map((item) => item.id), [plan.id]);
  assert.equal((await listLessonPlans(db, unitB.id, null)).length, 0);
  await assert.rejects(() => getLessonPlan(db, unitB.id, plan.id), /não encontrado/);
  await assert.rejects(() => attachments(db, unitB.id, plan.id), /não encontrado/);
  const crossUnitInput = await planInput(unitA.id, { classId: classB.id, subjectId: subjectB.id });
  await assert.rejects(() => createLessonPlan(db, unitA.id, crossUnitInput), /Turma inválida/);
});

test('acompanhamento exige ao menos duas modalidades e combina variáveis', async () => {
  const year = await createYear(db, 1, { name: '2042', minGrade: 6, minAttendance: 75 });
  const schoolClass = await createClass(db, 1, {
    year: year.id,
    name: 'Multimodal',
    shift: 'Tarde',
    capacity: 10,
    evaluationModes: ['Notas', 'Frequência'],
  });
  assert.deepEqual(schoolClass.evaluationModes, ['Notas', 'Frequência']);
  assert.equal(schoolClass.evaluationMode, 'Notas, Frequência');
  await assert.rejects(
    () => createClass(db, 1, { year: year.id, name: 'Modalidade única', shift: 'Tarde', capacity: 10, evaluationModes: ['Notas'] }),
    /pelo menos duas/,
  );
  const custom = await createClass(db, 1, {
    year: year.id,
    name: 'Acompanhamento livre',
    shift: 'Tarde',
    capacity: 10,
    evaluationModes: ['Notas', 'Relatório narrativo'],
  });
  assert.deepEqual(custom.evaluationModes, ['Notas', 'Relatório narrativo']);
  const subject = await createSubject(db, 1, { schoolClass: schoolClass.id, name: 'Matemática', evaluationModes: ['Notas', 'Descritivo'] });
  assert.deepEqual(subject.evaluationModes, ['Notas', 'Descritivo']);
  await assert.rejects(
    () => createSubject(db, 1, { schoolClass: schoolClass.id, name: 'Arte', evaluationModes: ['Descritivo'] }),
    /pelo menos duas/,
  );
  assert.deepEqual((await diary(db, 1, schoolClass.id, subject.id, '2042-03-01')).students, []);
});

test('planejamento deriva a classe da turma e exige classe quando há variações', async () => {
  const year = await createYear(db, 1, { name: '2035', minGrade: 6, minAttendance: 75 });
  await createClass(db, 1, { year: year.id, name: 'Rubi', variations: ['A', 'B'], shift: 'Tarde', capacity: 20 });
  const sections = (await classes(db, 1)).filter((item) => item.groupName === 'Rubi' && item.year === year.id);
  assert.equal(sections.length, 2);
  const subject = await createSubject(db, 1, { schoolClass: sections[1].id, name: 'Matemática' });
  const plan = await createLessonPlan(db, 1, await planInput(1, { classId: sections[1].id, subjectId: subject.id }));
  assert.equal(plan.section, sections[1].section);
  assert.equal(plan.schoolClass, sections[1].id);
  const legacy = await pglite.query(`INSERT INTO asu.classes(unit, year, name, group_name, section, course, stage, grade, shift, capacity, evaluation_mode)
    VALUES (1, ${year.id}, 'Jade', 'Jade', '', '', '', '', 'Tarde', 20, 'Não definido') RETURNING id`);
  await pglite.query(`INSERT INTO asu.classes(unit, year, name, group_name, section, course, stage, grade, shift, capacity, evaluation_mode)
    VALUES (1, ${year.id}, 'Jade A', 'Jade', 'A', '', '', '', 'Tarde', 20, 'Não definido')`);
  const legacyId = Number(legacy.rows[0].id);
  const legacySubject = await createSubject(db, 1, { schoolClass: legacyId, name: 'Matemática' });
  await assert.rejects(
    async () => createLessonPlan(db, 1, await planInput(1, { classId: legacyId, subjectId: legacySubject.id })),
    /Selecione a classe/,
  );
});

test('ocorrências têm tipo e limite de três por aluno a cada 60 dias', async () => {
  const year = await createYear(db, 1, { name: '2051', minGrade: 6, minAttendance: 75 });
  const schoolClass = await createClass(db, 1, { year: year.id, name: 'Turma Limite', shift: 'Tarde', capacity: 10, evaluationMode: 'Notas' });
  const subject = await createSubject(db, 1, { schoolClass: schoolClass.id, name: 'Matemática' });
  const student = await createStudent(db, 1, { name: 'Aluno Limite', birth: '2014-05-10', cpf: '11144477735' });
  const record = await createLessonRecord(db, 1, { classId: schoolClass.id, subjectId: subject.id, date: '2026-03-05', content: 'Aula' });
  const first = await addOccurrence(db, 1, record.id, { studentId: student.student.id, description: 'Primeira', severity: 'BAIXA', kind: 'ADVERTENCIA' });
  assert.equal(first.kind, 'ADVERTENCIA');
  await addOccurrence(db, 1, record.id, { studentId: student.student.id, description: 'Segunda', severity: 'MEDIA' });
  await addOccurrence(db, 1, record.id, { studentId: student.student.id, description: 'Terceira', severity: 'ALTA' });
  await assert.rejects(
    () => addOccurrence(db, 1, record.id, { studentId: student.student.id, description: 'Quarta', severity: 'BAIXA' }),
    /Limite de 3 ocorrências/,
  );
});

test('ocorrência da aula pode ser editada e excluída', async () => {
  const year = await createYear(db, 1, { name: '2050', minGrade: 6, minAttendance: 75 });
  const schoolClass = await createClass(db, 1, { year: year.id, name: 'Turma Ocorrência', shift: 'Tarde', capacity: 10, evaluationMode: 'Notas' });
  const subject = await createSubject(db, 1, { schoolClass: schoolClass.id, name: 'Matemática' });
  const record = await createLessonRecord(db, 1, { classId: schoolClass.id, subjectId: subject.id, date: '2026-03-04', content: 'Aula' });
  const occurrence = await addOccurrence(db, 1, record.id, { description: 'Primeira ocorrência', severity: 'BAIXA' });
  assert.equal(occurrence.description, 'Primeira ocorrência');
  const updated = await updateOccurrence(db, 1, record.id, occurrence.id, { description: 'Ocorrência atualizada', severity: 'ALTA' });
  assert.equal(updated.description, 'Ocorrência atualizada');
  assert.equal(updated.severity, 'ALTA');
  await removeOccurrence(db, 1, record.id, occurrence.id);
  const current = await getLessonRecord(db, 1, record.id);
  assert.equal(current.occurrences.some((item) => item.id === occurrence.id), false);
});


test('criar calendário não sobrescreve outro e alterações próprias respeitam a autoria', async () => {
  const year = await createYear(db, 1, { name: '2098', minGrade: 6, minAttendance: 75 });
  const owner = crypto.randomUUID();
  const other = crypto.randomUUID();
  const input = { year: year.id, name: 'Calendário de teste' };
  const calendar = await saveCalendar(db, 1, input, owner);
  assert.equal(calendar.createdBy, owner);
  await assert.rejects(saveCalendar(db, 1, input, other), /Já existe um calendário/);
  await assert.rejects(updateCalendar(db, 1, calendar.id, { ...input, name: 'Outro nome' }, other), NotFoundError);
  await assert.rejects(removeCalendar(db, 1, calendar.id, other), NotFoundError);
  const updated = await updateCalendar(db, 1, calendar.id, { ...input, name: 'Calendário atualizado' }, owner);
  assert.equal(updated.createdBy, owner);
  await removeCalendar(db, 1, calendar.id, owner);
});

test('matéria, calendário e horário têm edição e exclusão', async () => {
  const year = await createYear(db, 1, { name: '2099', minGrade: 6, minAttendance: 75 });
  const schoolClass = await createClass(db, 1, { year: year.id, name: 'Grupo Exclusão', shift: 'Tarde', capacity: 10, evaluationMode: 'Notas' });
  const subject = await createSubject(db, 1, { schoolClass: schoolClass.id, name: 'Matéria Exclusão', evaluationModes: ['Notas', 'Frequência'] });
  const calendar = await saveCalendar(db, 1, {
    year: year.id,
    name: 'Calendário 2099',
    startsOn: '2099-01-01',
    endsOn: '2099-12-31',
    events: [{ date: '2099-01-10', title: 'Início', type: 'EVENTO' }],
  });
  assert.equal(calendar.events.length, 1);
  await assert.rejects(
    () => saveCalendar(db, 1, { year: year.id, name: 'Calendário inválido', events: [{ date: '', title: '', type: '' }] }),
    /Preencha data, nome e tipo/,
  );
  const editedCalendar = await updateCalendar(db, 1, calendar.id, {
    year: year.id,
    name: 'Calendário editado',
    events: [{ date: '2099-02-01', title: 'Evento', type: 'FERIADO' }],
  });
  assert.equal(editedCalendar.name, 'Calendário editado');
  assert.equal(editedCalendar.events[0].type, 'FERIADO');

  const schedule = await saveSchedule(db, 1, { classId: schoolClass.id, subjectId: subject.id, weekday: 2, startsAt: '08:00', endsAt: '09:00', room: 'Sala 1' });
  const editedSchedule = await updateSchedule(db, 1, schedule.id, { classId: schoolClass.id, subjectId: subject.id, weekday: 3, startsAt: '10:00', endsAt: '11:00', room: 'Sala 2' });
  assert.equal(editedSchedule.weekday, 3);
  assert.equal(editedSchedule.startsAt, '10:00');
  assert.equal(editedSchedule.room, 'Sala 2');

  await removeSchedule(db, 1, schedule.id);
  await removeCalendar(db, 1, calendar.id);
  await deleteSubject(db, 1, subject.id);
  assert.equal((await subjects(db, 1, schoolClass.id)).length, 0);
});


test('datas de nascimento inválidas não geram idade nem impedem editar outros dados legados', async () => {
  const name = 'Participante de teste para idade';
  for (const birth of ['0001-11-11', '2023-02-29', '9999-12-31']) {
    await assert.rejects(() => createStudent(db, 1, { name, birth }), /data de nascimento/);
  }
  const { student } = await createStudent(db, 1, { name, birth: '2012-02-29' });
  assert.ok(student.age != null);
  for (const birth of ['0001-11-11', '2023-02-29']) {
    await db.execute(sql`UPDATE people SET birth = ${birth} WHERE id = ${student.id}`);
    assert.equal((await searchStudents(db, 1, name))[0].age, null);
    assert.equal((await requireStudent(db, 1, student.id)).student.age, null);
  }
  const edited = await updateStudent(db, 1, student.id, { name, birth: '2023-02-29', phone: '11911111111' });
  assert.equal(edited.student.phone, '11911111111');
  await assert.rejects(() => updateStudent(db, 1, student.id, { name, birth: '0001-11-11' }), /data de nascimento/);
  const corrected = await updateStudent(db, 1, student.id, { name, birth: '2012-02-29' });
  assert.equal(corrected.student.age, student.age);
});
