import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly } from '../lib/values';
import { requireClass } from './academic';
import { requireUnit } from './network';

export interface Homework {
  id: number;
  title: string;
  description: string;
  dueOn: string | null;
  createdAt: string | null;
}

export interface Occurrence {
  id: number;
  studentId: number | null;
  studentName: string;
  description: string;
  severity: string;
  kind: string;
  createdAt: string | null;
}

export interface LessonRecord {
  id: number;
  unit: number;
  planId: number | null;
  planTitle: string;
  classId: number;
  className: string;
  subjectId: number | null;
  subjectName: string;
  teacherId: number | null;
  teacherName: string;
  date: string;
  content: string;
  activities: string;
  homeworkText: string;
  occurrencesText: string;
  notes: string;
  meeting: number | null;
  createdAt: string | null;
  homework: Homework[];
  occurrences: Occurrence[];
}

export interface LessonRecordInput {
  planId?: number | null;
  classId: number;
  subjectId?: number | null;
  teacherId?: number | null;
  date: string;
  content?: string;
  activities?: string;
  homework?: string;
  occurrences?: string;
  notes?: string;
  meeting?: number | null;
}

export async function create(db: Database, unit: number, input: LessonRecordInput): Promise<LessonRecord> {
  await requireUnit(db, unit);
  await validate(db, unit, input);
  const id = await scalar<number>(db, sql`
    INSERT INTO lesson_records(unit, plan, class, subject, teacher, lesson_date, content, activities, homework,
      occurrences, notes, meeting)
    VALUES (${unit}, ${input.planId ?? null}, ${input.classId}, ${input.subjectId ?? null}, ${input.teacherId ?? null},
      ${input.date}, ${clean(input.content)}, ${clean(input.activities)}, ${clean(input.homework)},
      ${clean(input.occurrences)}, ${clean(input.notes)}, ${input.meeting ?? null}) RETURNING id
  `);
  return get(db, unit, Number(id));
}

export async function update(db: Database, unit: number, id: number, input: LessonRecordInput): Promise<LessonRecord> {
  await requireRecord(db, unit, id);
  await validate(db, unit, input);
  await db.execute(sql`
    UPDATE lesson_records SET plan = ${input.planId ?? null}, class = ${input.classId}, subject = ${input.subjectId ?? null},
      teacher = ${input.teacherId ?? null}, lesson_date = ${input.date}, content = ${clean(input.content)},
      activities = ${clean(input.activities)}, homework = ${clean(input.homework)}, occurrences = ${clean(input.occurrences)},
      notes = ${clean(input.notes)}, meeting = ${input.meeting ?? null}, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  return get(db, unit, id);
}

export async function remove(db: Database, unit: number, id: number): Promise<void> {
  const changed = await scalar<number>(db, sql`DELETE FROM lesson_records WHERE unit = ${unit} AND id = ${id} RETURNING id`);
  if (changed == null) throw new NotFoundError('Registro de aula não encontrado.');
}

export async function get(db: Database, unit: number, id: number): Promise<LessonRecord> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT r.id, r.unit, r.plan "planId", coalesce(lp.title, '') "planTitle", r.class "classId", c.name "className",
           r.subject "subjectId", coalesce(s.name, '') "subjectName", r.teacher "teacherId", coalesce(p.name, '') "teacherName",
           r.lesson_date "date", r.content, r.activities, r.homework, r.occurrences, r.notes, r.meeting, r.created_at "createdAt"
    FROM lesson_records r
    JOIN classes c ON c.id = r.class AND c.unit = r.unit
    LEFT JOIN subjects s ON s.id = r.subject AND s.unit = r.unit
    LEFT JOIN people p ON p.id = r.teacher AND p.unit = r.unit
    LEFT JOIN lesson_plans lp ON lp.id = r.plan AND lp.unit = r.unit
    WHERE r.unit = ${unit} AND r.id = ${id}
  `);
  if (!found) throw new NotFoundError('Registro de aula não encontrado.');
  return enrich(db, unit, found);
}

export async function list(
  db: Database,
  unit: number,
  filter: { classId?: number | null; planId?: number | null; subjectId?: number | null; teacherId?: number | null; from?: string | null; to?: string | null } = {},
): Promise<LessonRecord[]> {
  await requireUnit(db, unit);
  const classId = filter.classId ?? null;
  const planId = filter.planId ?? null;
  const subjectId = filter.subjectId ?? null;
  const teacherId = filter.teacherId ?? null;
  const from = filter.from ?? null;
  const to = filter.to ?? null;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT r.id, r.unit, r.plan "planId", coalesce(lp.title, '') "planTitle", r.class "classId", c.name "className",
           r.subject "subjectId", coalesce(s.name, '') "subjectName", r.teacher "teacherId", coalesce(p.name, '') "teacherName",
           r.lesson_date "date", r.content, r.activities, r.homework, r.occurrences, r.notes, r.meeting, r.created_at "createdAt"
    FROM lesson_records r
    JOIN classes c ON c.id = r.class AND c.unit = r.unit
    LEFT JOIN subjects s ON s.id = r.subject AND s.unit = r.unit
    LEFT JOIN people p ON p.id = r.teacher AND p.unit = r.unit
    LEFT JOIN lesson_plans lp ON lp.id = r.plan AND lp.unit = r.unit
    WHERE r.unit = ${unit}
      AND (${classId}::int IS NULL OR r.class = ${classId}::int)
      AND (${planId}::bigint IS NULL OR r.plan = ${planId}::bigint)
      AND (${subjectId}::int IS NULL OR r.subject = ${subjectId}::int)
      AND (${teacherId}::int IS NULL OR r.teacher = ${teacherId}::int)
      AND (${from}::date IS NULL OR r.lesson_date >= ${from}::date)
      AND (${to}::date IS NULL OR r.lesson_date <= ${to}::date)
    ORDER BY r.lesson_date DESC, r.id DESC
  `);
  return Promise.all(rows.map((entry) => enrich(db, unit, entry)));
}

export async function addHomework(
  db: Database,
  unit: number,
  recordId: number,
  input: { title: string; description?: string; dueOn?: string | null },
): Promise<Homework> {
  const record = await requireRecord(db, unit, recordId);
  if (clean(input.title) === '') throw new BusinessError('Informe o título da atividade.');
  const id = await scalar<number>(db, sql`
    INSERT INTO homework_assignments(unit, record, class, subject, title, description, due_on)
    VALUES (${unit}, ${recordId}, ${Number(record.class)}, ${record.subject ?? null}, ${clean(input.title)},
      ${clean(input.description)}, ${input.dueOn ?? null}) RETURNING id
  `);
  return (await homework(db, unit, recordId)).find((entry) => entry.id === Number(id))!;
}

async function hasOccurrenceKindColumn(db: Database): Promise<boolean> {
  return Boolean(await scalar<boolean>(db, sql`
    SELECT EXISTS(
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'classroom_occurrences' AND column_name = 'kind'
    )
  `));
}

async function ensureOccurrenceKindColumn(db: Database): Promise<boolean> {
  if (await hasOccurrenceKindColumn(db)) return true;
  try {
    await db.execute(sql`ALTER TABLE classroom_occurrences ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'OCORRENCIA'`);
    return await hasOccurrenceKindColumn(db);
  } catch {
    return false;
  }
}

async function enforceOccurrenceLimit(db: Database, studentId: number | null | undefined, excludeId = 0): Promise<void> {
  if (studentId == null) return;
  const total = await scalar<number>(db, sql`
    SELECT count(*) FROM classroom_occurrences
    WHERE student = ${studentId} AND id <> ${excludeId}
      AND created_at >= now() - interval '60 days'
  `);
  if (Number(total ?? 0) >= 3) {
    throw new BusinessError('Limite de 3 ocorrências a cada 60 dias por aluno. Aguarde o prazo para registrar outra ocorrência.');
  }
}

export async function addOccurrence(
  db: Database,
  unit: number,
  recordId: number,
  input: { studentId?: number | null; description: string; severity?: string | null; kind?: string | null },
): Promise<Occurrence> {
  const record = await requireRecord(db, unit, recordId);
  if (clean(input.description) === '') throw new BusinessError('Descreva a ocorrência.');
  if (input.studentId != null && !(await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM people WHERE id = ${input.studentId} AND unit = ${unit})
  `))) {
    throw new BusinessError('Participante inválido para esta unidade. Selecione um participante da unidade.');
  }
  const severity = clean(input.severity || 'BAIXA').toUpperCase();
  if (!['BAIXA', 'MEDIA', 'ALTA'].includes(severity)) throw new BusinessError('Gravidade da ocorrência inválida. Escolha Baixa, Média ou Alta.');
  const kind = clean(input.kind || 'OCORRENCIA').toUpperCase();
  if (!['OCORRENCIA', 'ADVERTENCIA'].includes(kind)) throw new BusinessError('Tipo de ocorrência inválido. Escolha Ocorrência ou Advertência.');
  await enforceOccurrenceLimit(db, input.studentId);
  const withKind = await ensureOccurrenceKindColumn(db);
  const id = withKind
    ? await scalar<number>(db, sql`
        INSERT INTO classroom_occurrences(unit, record, class, student, description, severity, kind)
        VALUES (${unit}, ${recordId}, ${Number(record.class)}, ${input.studentId ?? null}, ${clean(input.description)}, ${severity}, ${kind})
        RETURNING id
      `)
    : await scalar<number>(db, sql`
        INSERT INTO classroom_occurrences(unit, record, class, student, description, severity)
        VALUES (${unit}, ${recordId}, ${Number(record.class)}, ${input.studentId ?? null}, ${clean(input.description)}, ${severity})
        RETURNING id
      `);
  return (await occurrences(db, unit, recordId)).find((entry) => entry.id === Number(id))!;
}

export async function updateOccurrence(
  db: Database,
  unit: number,
  recordId: number,
  occurrenceId: number,
  input: { studentId?: number | null; description: string; severity?: string | null; kind?: string | null },
): Promise<Occurrence> {
  const record = await requireRecord(db, unit, recordId);
  if (!(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM classroom_occurrences WHERE id = ${occurrenceId} AND record = ${recordId} AND unit = ${unit})`))) {
    throw new NotFoundError('Ocorrência não encontrada.');
  }
  if (clean(input.description) === '') throw new BusinessError('Descreva a ocorrência.');
  if (input.studentId != null && !(await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM people WHERE id = ${input.studentId} AND unit = ${unit})
  `))) {
    throw new BusinessError('Participante inválido para esta unidade. Selecione um participante da unidade.');
  }
  const severity = clean(input.severity || 'BAIXA').toUpperCase();
  if (!['BAIXA', 'MEDIA', 'ALTA'].includes(severity)) throw new BusinessError('Gravidade da ocorrência inválida. Escolha Baixa, Média ou Alta.');
  const kind = clean(input.kind || 'OCORRENCIA').toUpperCase();
  if (!['OCORRENCIA', 'ADVERTENCIA'].includes(kind)) throw new BusinessError('Tipo de ocorrência inválido. Escolha Ocorrência ou Advertência.');
  await enforceOccurrenceLimit(db, input.studentId, occurrenceId);
  const withKind = await ensureOccurrenceKindColumn(db);
  if (withKind) {
    await db.execute(sql`
      UPDATE classroom_occurrences SET student = ${input.studentId ?? null}, description = ${clean(input.description)}, severity = ${severity}, kind = ${kind}
      WHERE id = ${occurrenceId} AND record = ${recordId} AND unit = ${unit}
    `);
  } else {
    await db.execute(sql`
      UPDATE classroom_occurrences SET student = ${input.studentId ?? null}, description = ${clean(input.description)}, severity = ${severity}
      WHERE id = ${occurrenceId} AND record = ${recordId} AND unit = ${unit}
    `);
  }
  return (await occurrences(db, unit, Number(record.id))).find((entry) => entry.id === occurrenceId)!;
}

export async function removeOccurrence(db: Database, unit: number, recordId: number, occurrenceId: number): Promise<void> {
  await requireRecord(db, unit, recordId);
  const changed = await scalar<number>(db, sql`
    DELETE FROM classroom_occurrences WHERE id = ${occurrenceId} AND record = ${recordId} AND unit = ${unit} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Ocorrência não encontrada.');
}

export async function homework(db: Database, unit: number, recordId: number): Promise<Homework[]> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, title, description, due_on "dueOn", created_at "createdAt"
    FROM homework_assignments WHERE unit = ${unit} AND record = ${recordId}
    ORDER BY created_at, id
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    title: String(entry.title ?? ''),
    description: String(entry.description ?? ''),
    dueOn: dateOnly(entry.dueOn),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

export async function occurrences(db: Database, unit: number, recordId: number): Promise<Occurrence[]> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT o.id, o.student "studentId", coalesce(p.name, '') "studentName", o.description, o.severity,
           coalesce(to_jsonb(o)->>'kind', 'OCORRENCIA') kind, o.created_at "createdAt"
    FROM classroom_occurrences o LEFT JOIN people p ON p.id = o.student
    WHERE o.unit = ${unit} AND o.record = ${recordId}
    ORDER BY o.created_at, o.id
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    studentId: entry.studentId == null ? null : Number(entry.studentId),
    studentName: String(entry.studentName ?? ''),
    description: String(entry.description ?? ''),
    severity: String(entry.severity ?? ''),
    kind: String(entry.kind ?? 'OCORRENCIA'),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

async function enrich(db: Database, unit: number, entry: Record<string, unknown>): Promise<LessonRecord> {
  const recordId = Number(entry.id);
  return {
    id: recordId,
    unit: Number(entry.unit),
    planId: entry.planId == null ? null : Number(entry.planId),
    planTitle: String(entry.planTitle ?? ''),
    classId: Number(entry.classId),
    className: String(entry.className ?? ''),
    subjectId: entry.subjectId == null ? null : Number(entry.subjectId),
    subjectName: String(entry.subjectName ?? ''),
    teacherId: entry.teacherId == null ? null : Number(entry.teacherId),
    teacherName: String(entry.teacherName ?? ''),
    date: dateOnly(entry.date) ?? '',
    content: String(entry.content ?? ''),
    activities: String(entry.activities ?? ''),
    homeworkText: String(entry.homework ?? ''),
    occurrencesText: String(entry.occurrences ?? ''),
    notes: String(entry.notes ?? ''),
    meeting: entry.meeting == null ? null : Number(entry.meeting),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
    homework: await homework(db, unit, recordId),
    occurrences: await occurrences(db, unit, recordId),
  };
}

async function requireRecord(db: Database, unit: number, id: number): Promise<Record<string, unknown>> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, class, subject, teacher FROM lesson_records WHERE id = ${id} AND unit = ${unit}
  `);
  if (!found) throw new NotFoundError('Registro de aula não encontrado.');
  return found;
}

async function validate(db: Database, unit: number, input: LessonRecordInput): Promise<void> {
  await requireClass(db, unit, input.classId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(clean(input.date))) throw new BusinessError('Data da aula inválida. Informe uma data no formato AAAA-MM-DD.');
  if (input.subjectId != null && !(await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM subjects WHERE id = ${input.subjectId} AND class = ${input.classId} AND unit = ${unit})
  `))) {
    throw new BusinessError('Matéria inválida para a turma. Selecione uma matéria da turma.');
  }
  if (input.teacherId != null && !(await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM people WHERE id = ${input.teacherId} AND unit = ${unit})
  `))) {
    throw new BusinessError('Educador inválido para esta unidade. Selecione um educador da unidade.');
  }
  if (input.planId != null) {
    const plan = await row<Record<string, unknown>>(db, sql`
      SELECT class FROM lesson_plans WHERE id = ${input.planId} AND unit = ${unit}
    `);
    if (!plan) throw new BusinessError('Planejamento não encontrado nesta unidade.');
    if (plan.class != null && Number(plan.class) !== input.classId) throw new BusinessError('O planejamento pertence a outra turma. Selecione um planejamento desta turma.');
  }
}

export const createRecord = create;
