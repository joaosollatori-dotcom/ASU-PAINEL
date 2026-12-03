import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly, timestamp } from '../lib/values';
import { requireClass, requireYear } from './academic';
import { requireUnit } from './network';
import { tablePdf } from '../lib/pdf';

export interface Enrollment {
  id: number;
  unit: number;
  student: number;
  studentName: string;
  schoolClass: number;
  className: string;
  year: number;
  yearName: string;
  origin: string;
  status: string;
  previous: number | null;
  application: number | null;
  notes: string;
  financialStatus: string;
  documentStatus: string;
  enrolledOn: string | null;
  updatedAt: string | null;
}

export interface EnrollmentEvent {
  id: number;
  eventType: string;
  description: string;
  details: string;
  occurredAt: string | null;
}

export async function list(db: Database, unit: number, status: string): Promise<Enrollment[]> {
  await requireUnit(db, unit);
  const filter = clean(status) === '' ? sql`` : sql` AND e.status = ${clean(status)}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT e.id, e.unit, e.student, p.name "studentName", e.class "schoolClass", c.name "className",
           e.year, y.name "yearName", e.origin, e.status, e.previous, e.application, e.notes,
           e.financial_status "financialStatus", e.document_status "documentStatus",
           e.enrolled_on "enrolledOn", e.updated_at "updatedAt"
    FROM enrollments e JOIN people p ON p.id = e.student AND p.unit = e.unit
    JOIN classes c ON c.id = e.class AND c.unit = e.unit
    JOIN years y ON y.id = e.year AND y.unit = e.unit
    WHERE e.unit = ${unit} ${filter} ORDER BY y.name DESC, p.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    student: Number(entry.student),
    studentName: String(entry.studentName ?? ''),
    schoolClass: Number(entry.schoolClass),
    className: String(entry.className ?? ''),
    year: Number(entry.year),
    yearName: String(entry.yearName ?? ''),
    origin: String(entry.origin ?? ''),
    status: String(entry.status ?? ''),
    previous: entry.previous == null ? null : Number(entry.previous),
    application: entry.application == null ? null : Number(entry.application),
    notes: String(entry.notes ?? ''),
    financialStatus: String(entry.financialStatus ?? ''),
    documentStatus: String(entry.documentStatus ?? ''),
    enrolledOn: dateOnly(entry.enrolledOn),
    updatedAt: timestamp(entry.updatedAt),
  }));
}

export async function requireEnrollment(db: Database, unit: number, id: number): Promise<Enrollment> {
  const found = (await list(db, unit, '')).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Matrícula não encontrada.');
  return found;
}

export async function reenrollments(db: Database, unit: number): Promise<Enrollment[]> {
  return (await list(db, unit, '')).filter((entry) => entry.previous != null);
}

async function closeYearImpl(db: Database, unit: number, yearId: number): Promise<{ closed: number }> {
  const year = await requireYear(db, unit, yearId);
  const active = (await list(db, unit, 'Ativa')).filter((entry) => entry.year === year.id);
  for (const item of active) {
    await db.execute(sql`UPDATE enrollments SET status = 'Concluída', updated_at = now() WHERE id = ${item.id} AND unit = ${unit}`);
    await event(db, unit, item.id, item.student, 'ANO_ENCERRADO', `Matrícula concluída no encerramento do ano letivo ${year.name}.`);
  }
  return { closed: active.length };
}

async function recordHistoryImpl(
  db: Database,
  unit: number,
  yearId: number,
  classId: number,
  students: number[],
): Promise<{ created: number; skipped: number }> {
  const target = await requireClass(db, unit, classId);
  if (target.year !== yearId) throw new BusinessError('A turma deve pertencer ao ano selecionado. Selecione uma turma desse ano.');
  if (students.length === 0) throw new BusinessError('Selecione ao menos um participante.');
  let created = 0;
  let skipped = 0;
  for (const student of students) {
    await assertStudent(db, unit, student);
    const already = await exists(db, sql`SELECT EXISTS(SELECT 1 FROM enrollments WHERE unit = ${unit} AND student = ${student} AND year = ${yearId})`);
    if (already) {
      skipped++;
      continue;
    }
    const id = await scalar<number>(db, sql`
      INSERT INTO enrollments(unit, student, class, year, origin, status, enrolled_on)
      VALUES (${unit}, ${student}, ${target.id}, ${yearId}, 'Histórico da unidade', 'Concluída', current_date) RETURNING id
    `);
    await event(db, unit, Number(id), student, 'MATRÍCULA_HISTÓRICA', `Registro histórico do ano ${target.yearName}.`);
    created++;
  }
  return { created, skipped };
}

async function createImpl(db: Database, unit: number, student: number, classId: number, origin: string): Promise<Enrollment> {
  const schoolClass = await requireClass(db, unit, classId);
  await assertStudent(db, unit, student);
  await assertVacancy(schoolClass.available);
  const id = await scalar<number>(db, sql`
    INSERT INTO enrollments(unit, student, class, year, origin, status)
    VALUES (${unit}, ${student}, ${schoolClass.id}, ${schoolClass.year}, ${origin.trim()}, 'Ativa') RETURNING id
  `);
  await event(db, unit, Number(id), student, 'MATRÍCULA_REGISTRADA', `Matrícula registrada com origem: ${origin.trim()}`);
  return requireEnrollment(db, unit, Number(id));
}

async function updateImpl(
  db: Database,
  unit: number,
  id: number,
  classId: number,
  origin: string,
  status: string,
  notes: string | null | undefined,
  financialStatus: string | null | undefined,
  documentStatus: string,
): Promise<Enrollment> {
  const current = await requireEnrollment(db, unit, id);
  const target = await requireClass(db, unit, classId);
  if (target.year !== current.year) throw new BusinessError('A turma deve pertencer ao ano letivo da matrícula. Selecione uma turma do mesmo ano.');
  if (target.id !== current.schoolClass) await assertVacancy(target.available);
  validateStatus(status);
  if (financialStatus != null) validateFinancialStatus(financialStatus);
  validateDocumentStatus(documentStatus);
  await db.execute(sql`
    UPDATE enrollments SET class = ${target.id}, origin = ${origin.trim()}, status = ${status},
      notes = ${notes == null ? current.notes : clean(notes)},
      financial_status = ${financialStatus == null ? current.financialStatus : financialStatus},
      document_status = ${documentStatus}, updated_at = now()
    WHERE id = ${id} AND unit = ${unit}
  `);
  await event(db, unit, id, current.student, 'MATRÍCULA_EDITADA', 'Dados da matrícula atualizados.');
  return requireEnrollment(db, unit, id);
}

async function setStatusImpl(db: Database, unit: number, id: number, status: string): Promise<Enrollment> {
  const enrollment = await requireEnrollment(db, unit, id);
  validateStatus(status);
  await db.execute(sql`UPDATE enrollments SET status = ${status} WHERE id = ${enrollment.id} AND unit = ${unit}`);
  await event(db, unit, id, enrollment.student, 'SITUAÇÃO_ALTERADA', `Nova situação: ${status}`);
  return requireEnrollment(db, unit, id);
}

async function transferClassImpl(db: Database, unit: number, id: number, destinationClass: number): Promise<Enrollment> {
  const source = await requireEnrollment(db, unit, id);
  if (source.status !== 'Ativa') throw new BusinessError('Somente matrícula ativa pode trocar de turma. Reative ou crie uma nova matrícula.');
  const target = await requireClass(db, unit, destinationClass);
  if (target.year !== source.year) throw new BusinessError('A turma de destino deve pertencer ao mesmo ano letivo. Selecione uma turma do ano atual.');
  await assertVacancy(target.available);
  await db.execute(sql`UPDATE enrollments SET class = ${destinationClass} WHERE id = ${id} AND unit = ${unit}`);
  await event(db, unit, id, source.student, 'TRANSFERÊNCIA_DE_TURMA', `${source.className} → ${target.name}`);
  return requireEnrollment(db, unit, id);
}

async function reenrollImpl(db: Database, unit: number, id: number, destinationClass: number): Promise<Enrollment> {
  const source = await requireEnrollment(db, unit, id);
  const target = await requireClass(db, unit, destinationClass);
  if (source.status !== 'Ativa') throw new BusinessError('Selecione uma inscrição ativa.');
  if (target.year === source.year) throw new BusinessError('A rematrícula exige outro período. Para o mesmo período, use transferência de turma.');
  await assertVacancy(target.available);
  const newId = await scalar<number>(db, sql`
    INSERT INTO enrollments(unit, student, class, year, origin, status, previous)
    VALUES (${unit}, ${source.student}, ${target.id}, ${target.year}, 'Rematrícula', 'Ativa', ${source.id}) RETURNING id
  `);
  await event(db, unit, Number(newId), source.student, 'REMATRÍCULA_REALIZADA', `Matrícula anterior: ${source.id}`);
  return requireEnrollment(db, unit, Number(newId));
}

async function undoReenrollmentImpl(db: Database, unit: number, id: number): Promise<Enrollment> {
  const enrollment = await requireEnrollment(db, unit, id);
  if (enrollment.previous == null) throw new BusinessError('Esta matrícula não foi criada por rematrícula. Use a ação de cancelamento da matrícula.');
  if (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM diary_entries WHERE enrollment = ${id})`)) {
    throw new BusinessError('Não é possível desfazer uma rematrícula que já possui lançamentos. Exclua os lançamentos antes.');
  }
  await db.execute(sql`
    UPDATE enrollments SET status = 'Cancelada', notes = 'Rematrícula desfeita', updated_at = now() WHERE id = ${id} AND unit = ${unit}
  `);
  await event(db, unit, id, enrollment.student, 'REMATRÍCULA_DESFEITA', 'Rematrícula cancelada sem excluir o histórico.');
  return requireEnrollment(db, unit, id);
}

async function transferUnitImpl(
  db: Database,
  unit: number,
  id: number,
  destinationUnit: number,
  destinationClass: number,
): Promise<Enrollment> {
  const source = await requireEnrollment(db, unit, id);
  if (source.status !== 'Ativa') throw new BusinessError('Somente matrícula ativa pode ser transferida. Reative ou crie uma nova matrícula.');
  if (destinationUnit === unit) throw new BusinessError('Selecione outra unidade.');
  await requireUnit(db, destinationUnit);
  const target = await requireClass(db, destinationUnit, destinationClass);
  await assertVacancy(target.available);
  const targetStudent = await scalar<number>(db, sql`
    INSERT INTO people(unit, name, category, email, phone, birth, education, contract)
    SELECT ${destinationUnit}, name, category, email, phone, birth, education, contract FROM people WHERE id = ${source.student} AND unit = ${unit}
    RETURNING id
  `);
  await copyStudentRecord(db, unit, source.student, destinationUnit, Number(targetStudent));
  await db.execute(sql`UPDATE enrollments SET status = 'Transferida' WHERE id = ${id}`);
  const newId = await scalar<number>(db, sql`
    INSERT INTO enrollments(unit, student, class, year, origin, status, previous)
    VALUES (${destinationUnit}, ${Number(targetStudent)}, ${target.id}, ${target.year}, 'Transferência entre unidades', 'Ativa', ${id}) RETURNING id
  `);
  await event(db, unit, id, source.student, 'TRANSFERÊNCIA_DE_UNIDADE', `Destino: unidade ${destinationUnit}`);
  await event(db, destinationUnit, Number(newId), Number(targetStudent), 'MATRÍCULA_RECEBIDA_POR_TRANSFERÊNCIA', `Origem: unidade ${unit}`);
  return requireEnrollment(db, destinationUnit, Number(newId));
}

export async function events(db: Database, unit: number, enrollmentId: number): Promise<EnrollmentEvent[]> {
  await requireEnrollment(db, unit, enrollmentId);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, event_type "eventType", description, details::text details, occurred_at "occurredAt"
    FROM enrollment_events WHERE unit = ${unit} AND enrollment = ${enrollmentId} ORDER BY occurred_at DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    eventType: String(entry.eventType ?? ''),
    description: String(entry.description ?? ''),
    details: String(entry.details ?? ''),
    occurredAt: timestamp(entry.occurredAt),
  }));
}

export async function reportPdf(db: Database, unit: number, status: string, year: number | null): Promise<Uint8Array> {
  const rows = (await list(db, unit, status))
    .filter((item) => year == null || item.year === year)
    .map((item) => [String(item.id), item.studentName, item.yearName, item.className, item.origin, item.status, item.documentStatus, item.enrolledOn ?? '']);
  return tablePdf({
    title: 'Relatório de matrículas',
    subtitle: `Situação: ${status || 'Todas'} · Ano: ${year ?? 'Todos'}`,
    columns: [
      { label: 'ID', width: 36 },
      { label: 'Aluno', width: 230 },
      { label: 'Ano', width: 42 },
      { label: 'Turma', width: 120 },
      { label: 'Origem', width: 95 },
      { label: 'Situação', width: 72 },
      { label: 'Documentos', width: 80 },
      { label: 'Data', width: 65 },
    ],
    rows,
  });
}

async function copyStudentRecord(
  db: Database,
  sourceUnit: number,
  sourceStudent: number,
  targetUnit: number,
  targetStudent: number,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO student_profiles(student, unit, cpf, rg_number, rg_issuer, rg_state, rg_issued_on,
      nationality, birth_place, gender, race_color, current_school, previous_school, postal_code, street,
      house_number, complement, district, city, state, emergency_contact_name, emergency_contact_phone,
      blood_type, allergies, medications, disabilities, special_needs, transport_required, notes)
    SELECT ${targetStudent}, ${targetUnit}, cpf, rg_number, rg_issuer, rg_state, rg_issued_on, nationality,
      birth_place, gender, race_color, current_school, previous_school, postal_code, street, house_number,
      complement, district, city, state, emergency_contact_name, emergency_contact_phone, blood_type,
      allergies, medications, disabilities, special_needs, transport_required, notes
    FROM student_profiles WHERE unit = ${sourceUnit} AND student = ${sourceStudent}
  `);
  const guardianLinks = await query<Record<string, unknown>>(db, sql`
    SELECT guardian, relationship, legal_responsible, financial_responsible, authorized_pickup,
           lives_with_student, priority, notes
    FROM guardians WHERE unit = ${sourceUnit} AND student = ${sourceStudent}
  `);
  for (const link of guardianLinks) {
    const sourceGuardian = Number(link.guardian);
    const targetGuardian = await scalar<number>(db, sql`
      INSERT INTO people(unit, name, category, email, phone, birth, education, contract)
      SELECT ${targetUnit}, name, category, email, phone, birth, education, contract FROM people WHERE id = ${sourceGuardian}
      RETURNING id
    `);
    await db.execute(sql`
      INSERT INTO guardian_profiles(guardian, unit, cpf, rg_number, occupation, workplace, postal_code,
        street, house_number, complement, district, city, state)
      SELECT ${Number(targetGuardian)}, ${targetUnit}, cpf, rg_number, occupation, workplace, postal_code, street,
        house_number, complement, district, city, state FROM guardian_profiles WHERE guardian = ${sourceGuardian}
    `);
    await db.execute(sql`
      INSERT INTO guardians(unit, student, guardian, relationship, legal_responsible, financial_responsible,
        authorized_pickup, lives_with_student, priority, notes)
      VALUES (${targetUnit}, ${targetStudent}, ${Number(targetGuardian)}, ${link.relationship}, ${link.legal_responsible},
        ${link.financial_responsible}, ${link.authorized_pickup}, ${link.lives_with_student}, ${link.priority}, ${link.notes})
    `);
  }
  await db.execute(sql`
    INSERT INTO student_documents(unit, student, document_type, display_name, file_name, mime_type,
      size_bytes, content, version, status, received_on, returned_on, notes)
    SELECT ${targetUnit}, ${targetStudent}, document_type, display_name, file_name, mime_type, size_bytes,
      content, version, status, received_on, returned_on, notes FROM student_documents
    WHERE unit = ${sourceUnit} AND student = ${sourceStudent} AND status <> 'Arquivado'
  `);
}

async function event(db: Database, unit: number, enrollment: number, student: number, type: string, description: string): Promise<void> {
  await db.execute(sql`
    INSERT INTO enrollment_events(unit, enrollment, student, event_type, description)
    VALUES (${unit}, ${enrollment}, ${student}, ${type}, ${description})
  `);
}

function validateStatus(status: string): void {
  if (!['Ativa', 'Cancelada', 'Transferida', 'Evadida', 'Concluída', 'Trancada'].includes(status)) {
    throw new BusinessError('Situação de matrícula inválida. Escolha uma situação permitida na lista.');
  }
}

function validateFinancialStatus(status: string): void {
  if (!['Não informado', 'Pendente', 'Aprovado', 'Isento'].includes(status)) throw new BusinessError('Situação financeira inválida. Escolha Não informado, Pendente, Aprovado ou Isento.');
}

function validateDocumentStatus(status: string): void {
  if (!['Pendente', 'Incompleto', 'Completo', 'Validado'].includes(status)) throw new BusinessError('Situação documental inválida. Escolha Pendente, Incompleto, Completo ou Validado.');
}

async function assertStudent(db: Database, unit: number, student: number): Promise<void> {
  const valid = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM people WHERE id = ${student} AND unit = ${unit}
      AND (category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = people.id AND pr.role = 'Aluno')))
  `);
  if (!valid) throw new BusinessError('Aluno inválido para esta unidade. Selecione um aluno da unidade.');
}

async function assertVacancy(available: number): Promise<void> {
  if (available <= 0) throw new BusinessError('Não há vaga disponível na turma de destino. Escolha outra turma ou aumente a capacidade.');
}

export const closeYear = withTransaction(closeYearImpl);
export const recordHistory = withTransaction(recordHistoryImpl);
export const create = withTransaction(createImpl);
export const update = withTransaction(updateImpl);
export const setStatus = withTransaction(setStatusImpl);
export const transferClass = withTransaction(transferClassImpl);
export const reenroll = withTransaction(reenrollImpl);
export const undoReenrollment = withTransaction(undoReenrollmentImpl);
export const transferUnit = withTransaction(transferUnitImpl);
