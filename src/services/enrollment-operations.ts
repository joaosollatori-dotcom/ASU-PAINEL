import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly, defaulted, timestamp } from '../lib/values';
import { createYear, requireClass, requireYear, years } from './academic';
import { create as createEnrollment, reenroll, requireEnrollment, type Enrollment } from './enrollments';
import { createStudent, requireStudent, validCpf, type GuardianInput, type StudentInput } from './students';
import { MAX_FILE_SIZE } from '../lib/http';

const APPLICATION_STATUSES = ['Recebida', 'Em análise', 'Deferida', 'Indeferida', 'Cancelada'];
const PHASE_TYPES = ['Cadastro', 'Documentos', 'Análise', 'Enturmação', 'Conclusão'];

export interface Settings {
  unit: number;
  year: number;
  portalEnabled: boolean;
  reenrollmentEnabled: boolean;
  financialStageRequired: boolean;
  documentsRequiredBeforeApproval: boolean;
  instructions: string;
  terms: string;
  updatedAt: string | null;
}

export interface Phase {
  id: number;
  unit: number;
  year: number;
  name: string;
  phaseType: string;
  position: number;
  required: boolean;
  active: boolean;
}

export interface Application {
  id: number;
  token: string;
  unit: number;
  year: number;
  yearName: string;
  desiredClass: number | null;
  desiredClassName: string;
  kind: string;
  studentName: string;
  birthDate: string | null;
  cpf: string;
  currentSchool: string;
  guardianName: string;
  guardianRelationship: string;
  guardianPhone: string;
  guardianEmail: string;
  origin: string;
  status: string;
  formData: string;
  reviewNotes: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  createdStudent: number | null;
  createdEnrollment: number | null;
  student: number | null;
}

export interface Invitation {
  id: number;
  unit: number;
  enrollment: number;
  studentName: string;
  guardian: number | null;
  guardianName: string;
  guardianEmail: string;
  guardianPhone: string;
  token: string;
  channel: string;
  destinationClass: number | null;
  destinationClassName: string;
  status: string;
  expiresAt: string | null;
  sentAt: string | null;
  acceptedAt: string | null;
  createdAt: string | null;
}

export async function settings(db: Database, unit: number, year: number): Promise<Settings> {
  await requireYear(db, unit, year);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT unit, year, portal_enabled "portalEnabled", reenrollment_enabled "reenrollmentEnabled",
           financial_stage_required "financialStageRequired",
           documents_required_before_approval "documentsRequiredBeforeApproval",
           instructions, terms, updated_at "updatedAt"
    FROM enrollment_settings WHERE unit = ${unit} AND year = ${year}
  `);
  if (!found) {
    return {
      unit,
      year,
      portalEnabled: false,
      reenrollmentEnabled: false,
      financialStageRequired: false,
      documentsRequiredBeforeApproval: false,
      instructions: '',
      terms: '',
      updatedAt: null,
    };
  }
  return {
    unit: Number(found.unit),
    year: Number(found.year),
    portalEnabled: Boolean(found.portalEnabled),
    reenrollmentEnabled: Boolean(found.reenrollmentEnabled),
    financialStageRequired: Boolean(found.financialStageRequired),
    documentsRequiredBeforeApproval: Boolean(found.documentsRequiredBeforeApproval),
    instructions: String(found.instructions ?? ''),
    terms: String(found.terms ?? ''),
    updatedAt: timestamp(found.updatedAt),
  };
}

async function saveSettingsImpl(
  db: Database,
  unit: number,
  year: number,
  input: { portalEnabled?: boolean; reenrollmentEnabled?: boolean; documentsRequiredBeforeApproval?: boolean; instructions?: string; terms?: string },
): Promise<Settings> {
  await requireYear(db, unit, year);
  await db.execute(sql`
    INSERT INTO enrollment_settings(unit, year, portal_enabled, reenrollment_enabled,
      financial_stage_required, documents_required_before_approval, instructions, terms)
    VALUES (${unit}, ${year}, ${Boolean(input.portalEnabled)}, ${Boolean(input.reenrollmentEnabled)}, false,
      ${Boolean(input.documentsRequiredBeforeApproval)}, ${clean(input.instructions)}, ${clean(input.terms)})
    ON CONFLICT (unit, year) DO UPDATE SET portal_enabled = excluded.portal_enabled,
      reenrollment_enabled = excluded.reenrollment_enabled,
      financial_stage_required = excluded.financial_stage_required,
      documents_required_before_approval = excluded.documents_required_before_approval,
      instructions = excluded.instructions, terms = excluded.terms, updated_at = now()
  `);
  return settings(db, unit, year);
}

export async function phases(db: Database, unit: number, year: number): Promise<Phase[]> {
  await requireYear(db, unit, year);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, year, name, phase_type "phaseType", position, required, active
    FROM enrollment_phases WHERE unit = ${unit} AND year = ${year} ORDER BY position
  `);
  return rows.map(toPhase);
}

function toPhase(entry: Record<string, unknown>): Phase {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    year: Number(entry.year),
    name: String(entry.name ?? ''),
    phaseType: String(entry.phaseType ?? ''),
    position: Number(entry.position),
    required: Boolean(entry.required),
    active: Boolean(entry.active),
  };
}

async function createPhaseImpl(db: Database, unit: number, year: number, input: { name: string; phaseType: string; position: number; required?: boolean; active?: boolean }): Promise<Phase> {
  await requireYear(db, unit, year);
  validatePhase(input.phaseType);
  const name = input.name.trim();
  const duplicate = await row<Record<string, unknown>>(db, sql`
    SELECT name, position FROM enrollment_phases
    WHERE unit = ${unit} AND year = ${year}
      AND (lower(name) = lower(${name}) OR position = ${input.position})
    LIMIT 1
  `);
  if (duplicate) {
    if (Number(duplicate.position) === input.position) {
      throw new BusinessError('Já existe uma fase nesta ordem no ano letivo. Escolha outra ordem.');
    }
    throw new BusinessError('Já existe uma fase com este nome no ano letivo. Escolha outro nome.');
  }
  const id = await scalar<number>(db, sql`
    INSERT INTO enrollment_phases(unit, year, name, phase_type, position, required, active)
    VALUES (${unit}, ${year}, ${name}, ${input.phaseType}, ${input.position},
      ${Boolean(input.required)}, ${Boolean(input.active)}) RETURNING id
  `);
  return phase(db, unit, year, Number(id));
}

async function updatePhaseImpl(db: Database, unit: number, year: number, id: number, input: { name: string; phaseType: string; position: number; required?: boolean; active?: boolean }): Promise<Phase> {
  await phase(db, unit, year, id);
  validatePhase(input.phaseType);
  await db.execute(sql`
    UPDATE enrollment_phases SET name = ${input.name.trim()}, phase_type = ${input.phaseType},
      position = ${input.position}, required = ${Boolean(input.required)}, active = ${Boolean(input.active)}
    WHERE id = ${id} AND unit = ${unit} AND year = ${year}
  `);
  return phase(db, unit, year, id);
}

async function deletePhaseImpl(db: Database, unit: number, year: number, id: number): Promise<void> {
  await phase(db, unit, year, id);
  await db.execute(sql`DELETE FROM enrollment_phases WHERE id = ${id} AND unit = ${unit} AND year = ${year}`);
}

async function phase(db: Database, unit: number, year: number, id: number): Promise<Phase> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, unit, year, name, phase_type "phaseType", position, required, active
    FROM enrollment_phases WHERE id = ${id} AND unit = ${unit} AND year = ${year}
  `);
  if (!found) throw new NotFoundError('Fase de matrícula não encontrada.');
  return toPhase(found);
}

export async function applications(db: Database, unit: number, status: string): Promise<Application[]> {
  const filter = clean(status) === '' ? sql`` : sql` AND a.status = ${status}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT a.id, a.token, a.unit, a.year, y.name "yearName", a.desired_class "desiredClass",
      coalesce(c.name, '') "desiredClassName", a.kind, a.student_name "studentName", a.birth_date "birthDate",
      a.cpf, a.current_school "currentSchool", a.guardian_name "guardianName",
      a.guardian_relationship "guardianRelationship", a.guardian_phone "guardianPhone",
      a.guardian_email "guardianEmail", a.origin, a.status, a.form_data::text "formData",
      a.review_notes "reviewNotes", a.submitted_at "submittedAt", a.reviewed_at "reviewedAt",
      a.created_student "createdStudent", a.created_enrollment "createdEnrollment", a.student
    FROM enrollment_applications a JOIN years y ON y.id = a.year AND y.unit = a.unit
    LEFT JOIN classes c ON c.id = a.desired_class AND c.unit = a.unit WHERE a.unit = ${unit} ${filter}
    ORDER BY a.submitted_at DESC
  `);
  return rows.map(toApplication);
}

function toApplication(entry: Record<string, unknown>): Application {
  return {
    id: Number(entry.id),
    token: String(entry.token ?? ''),
    unit: Number(entry.unit),
    year: Number(entry.year),
    yearName: String(entry.yearName ?? ''),
    desiredClass: entry.desiredClass == null ? null : Number(entry.desiredClass),
    desiredClassName: String(entry.desiredClassName ?? ''),
    kind: String(entry.kind ?? ''),
    studentName: String(entry.studentName ?? ''),
    birthDate: dateOnly(entry.birthDate),
    cpf: String(entry.cpf ?? ''),
    currentSchool: String(entry.currentSchool ?? ''),
    guardianName: String(entry.guardianName ?? ''),
    guardianRelationship: String(entry.guardianRelationship ?? ''),
    guardianPhone: String(entry.guardianPhone ?? ''),
    guardianEmail: String(entry.guardianEmail ?? ''),
    origin: String(entry.origin ?? ''),
    status: String(entry.status ?? ''),
    formData: String(entry.formData ?? '{}'),
    reviewNotes: String(entry.reviewNotes ?? ''),
    submittedAt: timestamp(entry.submittedAt),
    reviewedAt: timestamp(entry.reviewedAt),
    createdStudent: entry.createdStudent == null ? null : Number(entry.createdStudent),
    createdEnrollment: entry.createdEnrollment == null ? null : Number(entry.createdEnrollment),
    student: entry.student == null ? null : Number(entry.student),
  };
}

export async function requireApplication(db: Database, unit: number, id: number): Promise<Application> {
  const found = (await applications(db, unit, '')).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Inscrição de matrícula não encontrada.');
  return found;
}

async function createApplicationImpl(
  db: Database,
  unit: number,
  input: { year: number; desiredClass?: number | null; kind: string; origin?: string; studentId?: number | null; student: StudentInput },
): Promise<Application> {
  await requireYear(db, unit, input.year);
  const configured = await settings(db, unit, input.year);
  if (!configured.portalEnabled) throw new BusinessError('O portal de inscrições está fechado neste período. Aguarde a abertura ou fale com a secretaria.');
  if (input.kind === 'Rematrícula' && !configured.reenrollmentEnabled) throw new BusinessError('A rematrícula está fechada neste período. Aguarde a abertura ou fale com a secretaria.');
  if (input.desiredClass != null) {
    const target = await requireClass(db, unit, input.desiredClass);
    if (target.year !== input.year) throw new BusinessError('Turma e ano letivo não correspondem. Selecione uma turma do ano informado.');
  }
  if (!['Nova matrícula', 'Rematrícula'].includes(input.kind)) throw new BusinessError('Tipo de inscrição inválido. Escolha Nova matrícula ou Rematrícula.');
  const existing = input.studentId == null ? null : await requireStudent(db, unit, input.studentId);
  const student = existing?.student ?? input.student;
  const cpfDigits = clean(student.cpf).replace(/\D/g, '');
  if (cpfDigits !== '' && !validCpf(cpfDigits)) throw new BusinessError('CPF do aluno inválido. Confira os 11 dígitos.');
  const guardian = existing ? existing.guardians[0] ?? null : primaryGuardian(input.student);
  const relationship = existing && guardian && 'relationship' in guardian ? clean(guardian.relationship) : guardian ? guardianRelationship(input.student, guardian) : '';
  const birth = student.birth && /^\d{4}-\d{2}-\d{2}$/.test(student.birth) ? student.birth : null;
  const id = await scalar<number>(db, sql`
    INSERT INTO enrollment_applications(unit, year, desired_class, kind, student, student_name, birth_date,
      cpf, current_school, guardian_name, guardian_relationship, guardian_phone, guardian_email,
      origin, form_data)
    VALUES (${unit}, ${input.year}, ${input.desiredClass ?? null}, ${input.kind}, ${input.studentId ?? null},
      ${student.name.trim()}, ${birth}, ${clean(student.cpf)}, ${clean(student.currentSchool)},
      ${clean(guardian?.name)}, ${relationship}, ${clean(guardian?.phone)},
      ${clean(guardian?.email)}, ${defaulted(input.origin, 'Portal de pré-matrícula')},
      ${JSON.stringify(existing ? { studentId: existing.student.id } : input.student)}::jsonb) RETURNING id
  `);
  await event(db, unit, null, Number(id), input.studentId ?? null, 'INSCRIÇÃO_RECEBIDA', 'Inscrição recebida pelo portal.');
  return requireApplication(db, unit, Number(id));
}

async function preEnrollImpl(db: Database, unit: number, studentId: number): Promise<Application> {
  const detail = await requireStudent(db, unit, studentId);
  const target = await nextYear(db, unit, studentId);
  const already = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM enrollment_applications WHERE unit = ${unit} AND year = ${target.id} AND student = ${studentId}
      AND status NOT IN ('Cancelada', 'Indeferida'))
  `);
  if (already) throw new BusinessError(`Este participante já possui pré-matrícula para ${target.name}. Consulte a inscrição existente.`);
  const student = detail.student;
  const birth = student.birth && /^\d{4}-\d{2}-\d{2}$/.test(student.birth) ? student.birth : null;
  if (!birth) throw new BusinessError('Informe a data de nascimento antes de registrar a pré-matrícula.');
  const guardian = detail.guardians[0] ?? null;
  const id = await scalar<number>(db, sql`
    INSERT INTO enrollment_applications(unit, year, kind, student, student_name, birth_date, cpf,
      current_school, guardian_name, guardian_relationship, guardian_phone, guardian_email,
      origin, status, form_data)
    VALUES (${unit}, ${target.id}, 'Rematrícula', ${studentId}, ${student.name}, ${birth}, ${clean(student.cpf)},
      ${clean(student.currentSchool)}, ${guardian == null ? 'Não informado' : guardian.name},
      ${guardian == null ? 'Responsável' : clean(guardian.relationship)},
      ${guardian == null ? '' : clean(guardian.phone)}, ${guardian == null ? '' : clean(guardian.email)},
      'Pré-matrícula na ficha do aluno', 'Recebida',
      ${JSON.stringify({ studentId, origin: 'Ficha do aluno' })}::jsonb) RETURNING id
  `);
  await event(db, unit, null, Number(id), studentId, 'PRÉ_MATRÍCULA_REGISTRADA', `Pré-matrícula para ${target.name}.`);
  return requireApplication(db, unit, Number(id));
}

async function nextYear(db: Database, unit: number, studentId: number) {
  const latest = await scalar<number>(db, sql`
    SELECT CAST(y.name AS integer) FROM enrollments e JOIN years y ON y.id = e.year
    WHERE e.unit = ${unit} AND e.student = ${studentId} AND y.name ~ '^[0-9]{4}$'
    ORDER BY CAST(y.name AS integer) DESC LIMIT 1
  `);
  const base = Math.max(latest == null ? 0 : Number(latest), new Date().getFullYear());
  const name = String(base + 1);
  const all = await years(db, unit);
  const existing = all.find((entry) => entry.name === name);
  if (existing) return existing;
  const template = all[0] ?? null;
  return createYear(db, unit, {
    name,
    minGrade: template == null ? 6 : template.minGrade,
    minAttendance: template == null ? 75 : template.minAttendance,
  });
}

export interface ApplicationDocument {
  id: number;
  documentType: string;
  status: string;
  notes: string;
  fileName: string | null;
}

export async function applicationDocuments(db: Database, unit: number, id: number): Promise<ApplicationDocument[]> {
  await requireApplication(db, unit, id);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, document_type "documentType", status, notes, file_name "fileName"
    FROM application_documents WHERE unit = ${unit} AND application = ${id} ORDER BY id DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    documentType: String(entry.documentType ?? ''),
    status: String(entry.status ?? ''),
    notes: String(entry.notes ?? ''),
    fileName: entry.fileName == null ? null : String(entry.fileName),
  }));
}

async function addApplicationDocumentImpl(
  db: Database,
  unit: number,
  id: number,
  type: string,
  status: string,
  notes: string,
  file: File | null,
): Promise<ApplicationDocument[]> {
  const application = await requireApplication(db, unit, id);
  if (application.createdEnrollment != null) throw new BusinessError('A inscrição já foi convertida. Use os documentos do participante.');
  if (clean(type) === '' || !['Entregue', 'Validado', 'Dispensado'].includes(status)) throw new BusinessError('Documento ou situação inválida. Selecione o tipo e uma situação válida.');
  const waived = status === 'Dispensado';
  if (waived && clean(notes) === '') throw new BusinessError('Justifique a dispensa.');
  if (!waived && (!file || file.size === 0 || file.size > MAX_FILE_SIZE)) throw new BusinessError('Envie um arquivo de até 10 MB.');
  const content = waived ? null : new Uint8Array(await file!.arrayBuffer());
  await db.execute(sql`
    INSERT INTO application_documents(unit, application, document_type, status, notes, file_name, mime_type, content)
    VALUES (${unit}, ${id}, ${type.trim()}, ${status}, ${clean(notes)}, ${waived ? null : file!.name},
      ${waived ? null : file!.type}, ${content})
  `);
  return applicationDocuments(db, unit, id);
}

export async function applicationFile(db: Database, unit: number, id: number, document: number): Promise<{ fileName: string; mimeType: string; content: Uint8Array }> {
  await requireApplication(db, unit, id);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT file_name "fileName", coalesce(mime_type, 'application/octet-stream') "mimeType", content
    FROM application_documents WHERE id = ${document} AND unit = ${unit} AND application = ${id} AND content IS NOT NULL
  `);
  if (!found) throw new NotFoundError('Arquivo não encontrado. Atualize a página e tente novamente.');
  return { fileName: String(found.fileName ?? 'documento.bin'), mimeType: String(found.mimeType ?? 'application/octet-stream'), content: toBytes(found.content) };
}

async function checkRequiredDocuments(db: Database, unit: number, application: Application): Promise<void> {
  const configured = await settings(db, unit, application.year);
  const phasesList = await phases(db, unit, application.year);
  const required = configured.documentsRequiredBeforeApproval
    || phasesList.some((entry) => entry.active && entry.required && entry.phaseType === 'Documentos');
  if (!required) return;
  const missing = await query<Record<string, unknown>>(db, sql`
    SELECT r.name FROM required_documents r
    WHERE r.unit = ${unit} AND r.active AND r.required
      AND NOT EXISTS(SELECT 1 FROM application_documents d
                     WHERE d.application = ${application.id} AND d.unit = ${unit}
                       AND d.document_type = r.name AND d.status IN ('Validado', 'Dispensado'))
      AND (${application.student ?? null}::int IS NULL OR NOT EXISTS(SELECT 1 FROM student_documents sd
                     WHERE sd.student = ${application.student ?? null}::int AND sd.unit = ${unit}
                       AND sd.document_type = r.name AND sd.status = 'Validado'))
  `);
  if (missing.length > 0) {
    throw new BusinessError(`Documentos aguardando validação ou dispensa justificada: ${missing.map((entry) => String(entry.name)).join(', ')}. Regularize os documentos antes de deferir.`);
  }
}

async function updateApplicationStatusImpl(db: Database, unit: number, id: number, status: string, reviewNotes: string): Promise<Application> {
  const current = await requireApplication(db, unit, id);
  if (!APPLICATION_STATUSES.includes(status)) throw new BusinessError('Situação de inscrição inválida. Escolha uma situação permitida na lista.');
  if (current.status === 'Convertida') throw new BusinessError('Inscrição já convertida em matrícula. Consulte a matrícula gerada.');
  if (status === 'Deferida') await checkRequiredDocuments(db, unit, current);
  await db.execute(sql`
    UPDATE enrollment_applications SET status = ${status}, review_notes = ${clean(reviewNotes)}, reviewed_at = now()
    WHERE id = ${id} AND unit = ${unit}
  `);
  await event(db, unit, null, id, null, `INSCRIÇÃO_${normalize(status)}`, clean(reviewNotes));
  return requireApplication(db, unit, id);
}

async function convertApplicationImpl(db: Database, unit: number, id: number, schoolClass: number, origin: string): Promise<Enrollment> {
  const application = await requireApplication(db, unit, id);
  if (application.status !== 'Deferida') throw new BusinessError('Defira a inscrição antes de convertê-la em matrícula.');
  if (application.createdEnrollment != null) throw new BusinessError('Inscrição já convertida. Consulte a matrícula gerada.');
  await checkRequiredDocuments(db, unit, application);
  const target = await requireClass(db, unit, schoolClass);
  if (target.year !== application.year) throw new BusinessError('A turma deve pertencer ao período da inscrição. Selecione uma turma do ano da inscrição.');
  const student = application.student != null
    ? await requireStudent(db, unit, application.student)
    : await createStudent(db, unit, JSON.parse(application.formData) as StudentInput, { allowIncomplete: true });
  const active = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM enrollments WHERE unit = ${unit} AND student = ${student.student.id} AND year = ${application.year} AND status = 'Ativa')
  `);
  if (active) throw new BusinessError('Este participante já possui matrícula ativa neste período. Cancele a matrícula atual antes de criar outra.');
  const enrollment = await createEnrollment(db, unit, student.student.id, schoolClass, defaulted(origin, application.origin));
  await db.execute(sql`
    UPDATE enrollment_applications SET status = 'Convertida', reviewed_at = now(),
      created_student = ${student.student.id}, created_enrollment = ${enrollment.id} WHERE id = ${id} AND unit = ${unit}
  `);
  await db.execute(sql`
    INSERT INTO student_documents(unit, student, enrollment, document_type, display_name, file_name, mime_type, size_bytes, content, status, notes)
    SELECT ${unit}, ${student.student.id}, ${enrollment.id}, document_type, document_type, file_name,
      coalesce(mime_type, 'application/octet-stream'), octet_length(content), content, status, notes
    FROM application_documents WHERE unit = ${unit} AND application = ${id} AND content IS NOT NULL
  `);
  await db.execute(sql`UPDATE enrollments SET application = ${id} WHERE id = ${enrollment.id}`);
  await event(db, unit, enrollment.id, id, student.student.id, 'INSCRIÇÃO_CONVERTIDA', 'Matrícula criada a partir da inscrição.');
  return requireEnrollment(db, unit, enrollment.id);
}

export async function invitations(db: Database, unit: number, enrollment: number | null): Promise<Invitation[]> {
  const filter = enrollment == null ? sql`` : sql` AND i.enrollment = ${enrollment}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT i.id, i.unit, i.enrollment, s.name "studentName", i.guardian, coalesce(g.name, '') "guardianName",
      coalesce(g.email, '') "guardianEmail", coalesce(g.phone, '') "guardianPhone", i.token, i.channel,
      i.destination_class "destinationClass", coalesce(c.name, '') "destinationClassName", i.status,
      i.expires_at "expiresAt", i.sent_at "sentAt", i.accepted_at "acceptedAt", i.created_at "createdAt"
    FROM reenrollment_invitations i JOIN enrollments e ON e.id = i.enrollment AND e.unit = i.unit
    JOIN people s ON s.id = e.student AND s.unit = e.unit
    LEFT JOIN people g ON g.id = i.guardian AND g.unit = i.unit
    LEFT JOIN classes c ON c.id = i.destination_class AND c.unit = i.unit WHERE i.unit = ${unit} ${filter}
    ORDER BY i.created_at DESC
  `);
  return rows.map(toInvitation);
}

function toInvitation(entry: Record<string, unknown>): Invitation {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    enrollment: Number(entry.enrollment),
    studentName: String(entry.studentName ?? ''),
    guardian: entry.guardian == null ? null : Number(entry.guardian),
    guardianName: String(entry.guardianName ?? ''),
    guardianEmail: String(entry.guardianEmail ?? ''),
    guardianPhone: String(entry.guardianPhone ?? ''),
    token: String(entry.token ?? ''),
    channel: String(entry.channel ?? ''),
    destinationClass: entry.destinationClass == null ? null : Number(entry.destinationClass),
    destinationClassName: String(entry.destinationClassName ?? ''),
    status: String(entry.status ?? ''),
    expiresAt: timestamp(entry.expiresAt),
    sentAt: timestamp(entry.sentAt),
    acceptedAt: timestamp(entry.acceptedAt),
    createdAt: timestamp(entry.createdAt),
  };
}

async function createInvitationImpl(
  db: Database,
  unit: number,
  enrollmentId: number,
  input: { guardian?: number | null; channel: string; destinationClass?: number | null; validDays?: number | null },
): Promise<Invitation> {
  const enrollment = await requireEnrollment(db, unit, enrollmentId);
  if (input.destinationClass != null) await requireClass(db, unit, input.destinationClass);
  if (!['Link', 'E-mail', 'WhatsApp'].includes(input.channel)) throw new BusinessError('Canal de envio inválido. Escolha Link, E-mail ou WhatsApp.');
  const days = input.validDays == null ? 30 : Math.max(1, Math.min(input.validDays, 120));
  const id = await scalar<number>(db, sql`
    INSERT INTO reenrollment_invitations(unit, enrollment, guardian, channel, destination_class, expires_at)
    VALUES (${unit}, ${enrollment.id}, ${input.guardian ?? null}, ${input.channel}, ${input.destinationClass ?? null},
      now() + (${days} * interval '1 day')) RETURNING id
  `);
  await event(db, unit, enrollment.id, null, enrollment.student, 'LINK_REMATRÍCULA_CRIADO', input.channel);
  return requireInvitation(db, unit, Number(id));
}

async function markInvitationSentImpl(db: Database, unit: number, id: number): Promise<Invitation> {
  const invitation = await requireInvitation(db, unit, id);
  await db.execute(sql`UPDATE reenrollment_invitations SET status = 'Enviado', sent_at = now() WHERE id = ${id} AND unit = ${unit}`);
  await event(db, unit, invitation.enrollment, null, null, 'LINK_REMATRÍCULA_ENVIADO', invitation.channel);
  return requireInvitation(db, unit, id);
}

async function acceptInvitationImpl(db: Database, token: string, destinationClass: number | null): Promise<Enrollment> {
  const invitation = await invitationByToken(db, token);
  if (invitation.expiresAt && new Date(invitation.expiresAt).getTime() < Date.now()) {
    await db.execute(sql`UPDATE reenrollment_invitations SET status = 'Expirado' WHERE id = ${invitation.id}`);
    throw new BusinessError('Este link de rematrícula expirou. Solicite um novo link à secretaria.');
  }
  if (['Aceito', 'Cancelado', 'Expirado'].includes(invitation.status)) throw new BusinessError('Este link de rematrícula não está disponível. Solicite um novo link à secretaria.');
  const destination = invitation.destinationClass ?? destinationClass;
  if (destination == null) throw new BusinessError('Selecione a turma da rematrícula.');
  const target = await requireClass(db, invitation.unit, destination);
  const configured = await settings(db, invitation.unit, target.year);
  if (!configured.reenrollmentEnabled) throw new BusinessError('A rematrícula online está fechada no período de destino. Aguarde a abertura ou fale com a secretaria.');
  const created = await reenroll(db, invitation.unit, invitation.enrollment, destination);
  await db.execute(sql`UPDATE reenrollment_invitations SET status = 'Aceito', accepted_at = now() WHERE id = ${invitation.id}`);
  await event(db, invitation.unit, created.id, null, created.student, 'REMATRÍCULA_ONLINE_CONCLUÍDA', 'Link aceito pelo responsável.');
  return created;
}

export async function invitationByToken(db: Database, token: string): Promise<Invitation> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT i.id, i.unit, i.enrollment, s.name "studentName", i.guardian, coalesce(g.name, '') "guardianName",
      coalesce(g.email, '') "guardianEmail", coalesce(g.phone, '') "guardianPhone", i.token, i.channel,
      i.destination_class "destinationClass", coalesce(c.name, '') "destinationClassName", i.status,
      i.expires_at "expiresAt", i.sent_at "sentAt", i.accepted_at "acceptedAt", i.created_at "createdAt"
    FROM reenrollment_invitations i JOIN enrollments e ON e.id = i.enrollment
    JOIN people s ON s.id = e.student LEFT JOIN people g ON g.id = i.guardian
    LEFT JOIN classes c ON c.id = i.destination_class WHERE i.token = ${token}::uuid
  `);
  if (rows.length === 0) throw new NotFoundError('Link de rematrícula não encontrado.');
  return toInvitation(rows[0]);
}

async function requireInvitation(db: Database, unit: number, id: number): Promise<Invitation> {
  const found = (await invitations(db, unit, null)).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Convite de rematrícula não encontrado.');
  return found;
}

async function event(
  db: Database,
  unit: number,
  enrollment: number | null,
  application: number | null,
  student: number | null,
  type: string,
  description: string,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO enrollment_events(unit, enrollment, application, student, event_type, description)
    VALUES (${unit}, ${enrollment}, ${application}, ${student}, ${type}, ${clean(description)})
  `);
}

function validatePhase(phaseType: string): void {
  if (!PHASE_TYPES.includes(phaseType)) throw new BusinessError('Tipo de fase inválido. Escolha Cadastro, Documentos, Análise, Financeiro, Enturmação ou Conclusão.');
}

function primaryGuardian(student: StudentInput): GuardianInput | null {
  if (student.mother && clean(student.mother.name) !== '') return student.mother;
  if (student.father && clean(student.father.name) !== '') return student.father;
  if (student.additionalGuardians) {
    for (const guardian of student.additionalGuardians) {
      if (guardian.person && clean(guardian.person.name) !== '') return guardian.person;
    }
  }
  return null;
}

function guardianRelationship(student: StudentInput, guardian: GuardianInput): string {
  if (guardian === student.mother) return 'Mãe';
  if (guardian === student.father) return 'Pai';
  for (const entry of student.additionalGuardians ?? []) {
    if (entry.person === guardian) return entry.relationship;
  }
  return 'Responsável';
}

function normalize(value: string): string {
  return value.toUpperCase().replace(/ /g, '_').replace(/Á/g, 'A').replace(/Í/g, 'I');
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array();
}

export const saveSettings = withTransaction(saveSettingsImpl);
export const createPhase = withTransaction(createPhaseImpl);
export const updatePhase = withTransaction(updatePhaseImpl);
export const deletePhase = withTransaction(deletePhaseImpl);
export const createApplication = withTransaction(createApplicationImpl);
export const preEnroll = withTransaction(preEnrollImpl);
export const addApplicationDocument = withTransaction(addApplicationDocumentImpl);
export const updateApplicationStatus = withTransaction(updateApplicationStatusImpl);
export const convertApplication = withTransaction(convertApplicationImpl);
export const createInvitation = withTransaction(createInvitationImpl);
export const markInvitationSent = withTransaction(markInvitationSentImpl);
export const acceptInvitation = withTransaction(acceptInvitationImpl);
