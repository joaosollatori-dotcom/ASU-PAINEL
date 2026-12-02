import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { fileBytes, safeFileName } from '../lib/http';
import { defaulted, clean, dateOnly } from '../lib/values';
import { requireUnit } from './network';

export interface LessonPlan {
  id: number;
  unit: number;
  classId: number | null;
  className: string;
  subjectId: number | null;
  subjectName: string;
  teacherId: number | null;
  teacherName: string;
  title: string;
  scheduledOn: string | null;
  status: string;
  objective: string;
  provocation: string;
  referencesText: string;
  warmup: string;
  creation: string;
  sharing: string;
  resources: string;
  evaluation: string;
  notes: string;
  createdAt: string | null;
}

export interface LessonPlanAttachment {
  id: number;
  unit: number;
  lessonPlan: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string | null;
}

export interface LessonPlanInput {
  classId?: number | null;
  subjectId?: number | null;
  teacherId?: number | null;
  title: string;
  scheduledOn?: string | null;
  status?: string;
  objective?: string;
  provocation?: string;
  referencesText?: string;
  warmup?: string;
  creation?: string;
  sharing?: string;
  resources?: string;
  evaluation?: string;
  notes?: string;
}

export async function attachments(db: Database, unit: number, planId: number): Promise<LessonPlanAttachment[]> {
  await requirePlan(db, unit, planId);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, lesson_plan "lessonPlan", file_name "fileName", mime_type "mimeType",
           size_bytes "sizeBytes", created_at "createdAt"
    FROM lesson_plan_attachments
    WHERE unit = ${unit} AND lesson_plan = ${planId}
    ORDER BY created_at, id
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    lessonPlan: Number(entry.lessonPlan),
    fileName: String(entry.fileName ?? ''),
    mimeType: String(entry.mimeType ?? ''),
    sizeBytes: Number(entry.sizeBytes ?? 0),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

async function addAttachmentImpl(db: Database, unit: number, planId: number, file: File | null): Promise<LessonPlanAttachment> {
  await requirePlan(db, unit, planId);
  const content = await fileBytes(file);
  const id = await scalar<number>(db, sql`
    INSERT INTO lesson_plan_attachments(unit, lesson_plan, file_name, mime_type, size_bytes, content)
    VALUES (${unit}, ${planId}, ${safeFileName(file?.name)}, ${defaulted(file?.type, 'application/octet-stream')},
      ${file!.size}, ${content}) RETURNING id
  `);
  return (await attachments(db, unit, planId)).find((entry) => entry.id === Number(id))!;
}

export async function attachmentFile(
  db: Database,
  unit: number,
  planId: number,
  attachmentId: number,
): Promise<{ fileName: string; mimeType: string; content: Uint8Array }> {
  await requirePlan(db, unit, planId);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT file_name "fileName", mime_type "mimeType", content
    FROM lesson_plan_attachments
    WHERE unit = ${unit} AND lesson_plan = ${planId} AND id = ${attachmentId}
  `);
  if (!found) throw new NotFoundError('Arquivo do planejamento não encontrado.');
  return {
    fileName: String(found.fileName ?? 'arquivo.bin'),
    mimeType: String(found.mimeType ?? 'application/octet-stream'),
    content: toBytes(found.content),
  };
}

async function removeAttachmentImpl(db: Database, unit: number, planId: number, attachmentId: number): Promise<void> {
  await requirePlan(db, unit, planId);
  const changed = await scalar<number>(db, sql`
    DELETE FROM lesson_plan_attachments
    WHERE unit = ${unit} AND lesson_plan = ${planId} AND id = ${attachmentId} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Arquivo do planejamento não encontrado.');
}

async function requirePlan(db: Database, unit: number, planId: number): Promise<void> {
  if (!(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM lesson_plans WHERE id = ${planId} AND unit = ${unit})`))) {
    throw new NotFoundError('Planejamento não encontrado nesta unidade.');
  }
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array();
}

export async function list(db: Database, unit: number, classId: number | null): Promise<LessonPlan[]> {
  await requireUnit(db, unit);
  const filter = classId == null ? sql`` : sql` AND lp.class = ${classId}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT lp.id, lp.unit, lp.class "classId", lp.subject "subjectId", lp.teacher "teacherId", lp.title,
           lp.scheduled_on "scheduledOn", lp.status, lp.objective, lp.provocation, lp.references_text "referencesText",
           lp.warmup, lp.creation, lp.sharing, lp.resources, lp.evaluation, lp.notes, lp.created_at "createdAt",
           c.name "className", s.name "subjectName", p.name "teacherName"
    FROM lesson_plans lp
    LEFT JOIN classes c ON c.id = lp.class AND c.unit = lp.unit
    LEFT JOIN subjects s ON s.id = lp.subject AND s.unit = lp.unit
    LEFT JOIN people p ON p.id = lp.teacher AND p.unit = lp.unit
    WHERE lp.unit = ${unit} ${filter}
    ORDER BY lp.scheduled_on DESC NULLS LAST, lp.created_at DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    classId: entry.classId == null ? null : Number(entry.classId),
    className: String(entry.className ?? ''),
    subjectId: entry.subjectId == null ? null : Number(entry.subjectId),
    subjectName: String(entry.subjectName ?? ''),
    teacherId: entry.teacherId == null ? null : Number(entry.teacherId),
    teacherName: String(entry.teacherName ?? ''),
    title: String(entry.title ?? ''),
    scheduledOn: dateOnly(entry.scheduledOn),
    status: String(entry.status ?? ''),
    objective: String(entry.objective ?? ''),
    provocation: String(entry.provocation ?? ''),
    referencesText: String(entry.referencesText ?? ''),
    warmup: String(entry.warmup ?? ''),
    creation: String(entry.creation ?? ''),
    sharing: String(entry.sharing ?? ''),
    resources: String(entry.resources ?? ''),
    evaluation: String(entry.evaluation ?? ''),
    notes: String(entry.notes ?? ''),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

async function createImpl(db: Database, unit: number, input: LessonPlanInput): Promise<LessonPlan> {
  await requireUnit(db, unit);
  await validate(db, unit, input);
  const id = await scalar<number>(db, sql`
    INSERT INTO lesson_plans(unit, class, subject, teacher, title, scheduled_on, status, objective, provocation,
      references_text, warmup, creation, sharing, resources, evaluation, notes)
    VALUES (${unit}, ${input.classId ?? null}, ${input.subjectId ?? null}, ${input.teacherId ?? null}, ${input.title.trim()},
      ${parseDate(input.scheduledOn)}, ${status(input.status)}, ${clean(input.objective)}, ${clean(input.provocation)},
      ${clean(input.referencesText)}, ${clean(input.warmup)}, ${clean(input.creation)}, ${clean(input.sharing)},
      ${clean(input.resources)}, ${clean(input.evaluation)}, ${clean(input.notes)}) RETURNING id
  `);
  return (await list(db, unit, null)).find((entry) => entry.id === Number(id))!;
}

async function updateImpl(db: Database, unit: number, id: number, input: LessonPlanInput): Promise<LessonPlan> {
  await requireUnit(db, unit);
  await validate(db, unit, input);
  const changed = await scalar<number>(db, sql`
    UPDATE lesson_plans SET class = ${input.classId ?? null}, subject = ${input.subjectId ?? null},
      teacher = ${input.teacherId ?? null}, title = ${input.title.trim()}, scheduled_on = ${parseDate(input.scheduledOn)},
      status = ${status(input.status)}, objective = ${clean(input.objective)}, provocation = ${clean(input.provocation)},
      references_text = ${clean(input.referencesText)}, warmup = ${clean(input.warmup)}, creation = ${clean(input.creation)},
      sharing = ${clean(input.sharing)}, resources = ${clean(input.resources)}, evaluation = ${clean(input.evaluation)},
      notes = ${clean(input.notes)}, updated_at = now()
    WHERE unit = ${unit} AND id = ${id} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Planejamento não encontrado nesta unidade.');
  return (await list(db, unit, null)).find((entry) => entry.id === id)!;
}

async function removeImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireUnit(db, unit);
  const changed = await scalar<number>(db, sql`DELETE FROM lesson_plans WHERE unit = ${unit} AND id = ${id} RETURNING id`);
  if (changed == null) throw new NotFoundError('Planejamento não encontrado nesta unidade.');
}

async function validate(db: Database, unit: number, input: LessonPlanInput): Promise<void> {
  if (!input || !input.title || input.title.trim() === '') throw new BusinessError('Informe o título do planejamento.');
  if (input.classId != null && !(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM classes WHERE id = ${input.classId} AND unit = ${unit})`))) {
    throw new BusinessError('Turma inválida para esta unidade.');
  }
  if (input.subjectId != null) {
    if (input.classId == null || !(await exists(db, sql`
      SELECT EXISTS(SELECT 1 FROM subjects WHERE id = ${input.subjectId} AND class = ${input.classId} AND unit = ${unit})
    `))) {
      throw new BusinessError('Atividade inválida para a turma selecionada.');
    }
  }
  if (input.teacherId != null && !(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM people WHERE id = ${input.teacherId} AND unit = ${unit})`))) {
    throw new BusinessError('Educador inválido para esta unidade.');
  }
}

function parseDate(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new BusinessError('Data da aula inválida.');
  return text;
}

function status(value: string | undefined): string {
  const selected = value == null || value.trim() === '' ? 'RASCUNHO' : value.trim().toUpperCase();
  if (!['RASCUNHO', 'PRONTO', 'APLICADO', 'ARQUIVADO'].includes(selected)) throw new BusinessError('Situação do planejamento inválida.');
  return selected;
}

export const create = withTransaction(createImpl);
export const update = withTransaction(updateImpl);
export const remove = withTransaction(removeImpl);
export const addAttachment = withTransaction(addAttachmentImpl);
export const removeAttachment = withTransaction(removeAttachmentImpl);
