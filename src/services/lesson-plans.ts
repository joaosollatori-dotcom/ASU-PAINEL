import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { fileBytes, safeFileName } from '../lib/http';
import { clean, dateOnly, defaulted } from '../lib/values';
import { requireUnit } from './network';

export type LessonLevel = 'ANNUAL' | 'PERIOD' | 'MONTHLY' | 'WEEKLY' | 'LESSON';

const LEVELS: LessonLevel[] = ['ANNUAL', 'PERIOD', 'MONTHLY', 'WEEKLY', 'LESSON'];
const PARENT_LEVEL: Partial<Record<LessonLevel, LessonLevel>> = {
  PERIOD: 'ANNUAL',
  MONTHLY: 'PERIOD',
  WEEKLY: 'MONTHLY',
  LESSON: 'WEEKLY',
};
const STATUSES = ['RASCUNHO', 'ENVIADO', 'EM_ANALISE', 'APROVADO', 'DEVOLVIDO', 'ARQUIVADO'];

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
  level: LessonLevel;
  parentId: number | null;
  parentTitle: string;
  periodId: number | null;
  periodName: string;
  referenceStart: string | null;
  referenceEnd: string | null;
  objective: string;
  provocation: string;
  referencesText: string;
  warmup: string;
  creation: string;
  sharing: string;
  resources: string;
  methodology: string;
  activities: string;
  evaluation: string;
  notes: string;
  bnccSkills: string[];
  details: Record<string, unknown>;
  currentVersion: number;
  approvedVersion: number | null;
  submittedAt: string | null;
  approvedAt: string | null;
  returnedAt: string | null;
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
  level?: string | null;
  parentId?: number | null;
  periodId?: number | null;
  referenceStart?: string | null;
  referenceEnd?: string | null;
  objective?: string;
  provocation?: string;
  referencesText?: string;
  warmup?: string;
  creation?: string;
  sharing?: string;
  resources?: string;
  methodology?: string;
  activities?: string;
  evaluation?: string;
  notes?: string;
  bnccSkills?: string[];
  details?: Record<string, unknown>;
}

export interface LessonPlanFilter {
  classId?: number | null;
  subjectId?: number | null;
  teacherId?: number | null;
  status?: string | null;
  level?: string | null;
  parentId?: number | null;
  from?: string | null;
  to?: string | null;
  query?: string | null;
  year?: number | null;
}

export interface LessonPlanVersion {
  id: number;
  version: number;
  status: string;
  snapshot: Record<string, unknown>;
  createdAt: string | null;
}

export interface LessonPlanReview {
  id: number;
  version: number;
  action: string;
  comment: string;
  reviewer: string | null;
  createdAt: string | null;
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

export async function list(db: Database, unit: number, filter: number | null | LessonPlanFilter = null): Promise<LessonPlan[]> {
  await requireUnit(db, unit);
  const options: LessonPlanFilter = typeof filter === 'object' && filter !== null ? filter : { classId: filter };
  const classId = options.classId ?? null;
  const subjectId = options.subjectId ?? null;
  const teacherId = options.teacherId ?? null;
  const status = normalizeStatus(options.status) ?? null;
  const level = normalizeLevel(options.level) ?? null;
  const parentId = options.parentId ?? null;
  const from = options.from ?? null;
  const to = options.to ?? null;
  const search = clean(options.query);
  const year = options.year ?? null;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT lp.id, lp.unit, lp.class "classId", lp.subject "subjectId", lp.teacher "teacherId", lp.title,
           lp.scheduled_on "scheduledOn", lp.status, lp.level, lp.parent "parentId", lp.period "periodId",
           lp.reference_start "referenceStart", lp.reference_end "referenceEnd", lp.objective, lp.provocation,
           lp.references_text "referencesText", lp.warmup, lp.creation, lp.sharing, lp.resources, lp.methodology,
           lp.activities, lp.evaluation, lp.notes, lp.bncc_skills "bnccSkills", lp.details, lp.current_version "currentVersion",
           lp.approved_version "approvedVersion", lp.submitted_at "submittedAt", lp.approved_at "approvedAt",
           lp.returned_at "returnedAt", lp.created_at "createdAt",
           c.name "className", s.name "subjectName", p.name "teacherName", parent.title "parentTitle",
           period.name "periodName"
    FROM lesson_plans lp
    LEFT JOIN classes c ON c.id = lp.class AND c.unit = lp.unit
    LEFT JOIN subjects s ON s.id = lp.subject AND s.unit = lp.unit
    LEFT JOIN people p ON p.id = lp.teacher AND p.unit = lp.unit
    LEFT JOIN lesson_plans parent ON parent.id = lp.parent AND parent.unit = lp.unit
    LEFT JOIN academic_periods period ON period.id = lp.period AND period.unit = lp.unit
    WHERE lp.unit = ${unit}
      AND (${classId}::int IS NULL OR lp.class = ${classId}::int)
      AND (${subjectId}::int IS NULL OR lp.subject = ${subjectId}::int)
      AND (${teacherId}::int IS NULL OR lp.teacher = ${teacherId}::int)
      AND (${status}::text IS NULL OR lp.status = ${status}::text)
      AND (${level}::text IS NULL OR lp.level = ${level}::text)
      AND (${parentId}::bigint IS NULL OR lp.parent = ${parentId}::bigint)
      AND (${from}::date IS NULL OR lp.scheduled_on >= ${from}::date)
      AND (${to}::date IS NULL OR lp.scheduled_on <= ${to}::date)
      AND (${year}::int IS NULL OR c.year = ${year}::int)
      AND (${search}::text = '' OR lp.title ILIKE ${`%${search}%`} OR lp.objective ILIKE ${`%${search}%`})
    ORDER BY lp.scheduled_on DESC NULLS LAST, lp.created_at DESC
  `);
  return rows.map(toPlan);
}

function toPlan(entry: Record<string, unknown>): LessonPlan {
  return {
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
    level: normalizeLevel(entry.level) ?? 'LESSON',
    parentId: entry.parentId == null ? null : Number(entry.parentId),
    parentTitle: String(entry.parentTitle ?? ''),
    periodId: entry.periodId == null ? null : Number(entry.periodId),
    periodName: String(entry.periodName ?? ''),
    referenceStart: dateOnly(entry.referenceStart),
    referenceEnd: dateOnly(entry.referenceEnd),
    objective: String(entry.objective ?? ''),
    provocation: String(entry.provocation ?? ''),
    referencesText: String(entry.referencesText ?? ''),
    warmup: String(entry.warmup ?? ''),
    creation: String(entry.creation ?? ''),
    sharing: String(entry.sharing ?? ''),
    resources: String(entry.resources ?? ''),
    methodology: String(entry.methodology ?? ''),
    activities: String(entry.activities ?? ''),
    evaluation: String(entry.evaluation ?? ''),
    notes: String(entry.notes ?? ''),
    bnccSkills: toStringArray(entry.bnccSkills),
    details: entry.details && typeof entry.details === 'object' ? (entry.details as Record<string, unknown>) : {},
    currentVersion: Number(entry.currentVersion ?? 1),
    approvedVersion: entry.approvedVersion == null ? null : Number(entry.approvedVersion),
    submittedAt: entry.submittedAt == null ? null : String(entry.submittedAt),
    approvedAt: entry.approvedAt == null ? null : String(entry.approvedAt),
    returnedAt: entry.returnedAt == null ? null : String(entry.returnedAt),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  };
}

function toStringArray(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => clean(item)).filter(Boolean);
  if (typeof value === 'string' && value.trim() !== '') {
    try {
      const parsed = JSON.parse(value);
      if (Array.isArray(parsed)) return parsed.map((item) => clean(item)).filter(Boolean);
    } catch {
      return value.split(',').map((item) => item.trim()).filter(Boolean);
    }
  }
  return [];
}

export async function get(db: Database, unit: number, id: number): Promise<LessonPlan> {
  const found = (await list(db, unit, null)).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Planejamento não encontrado nesta unidade.');
  return found;
}

async function createImpl(db: Database, unit: number, input: LessonPlanInput): Promise<LessonPlan> {
  await requireUnit(db, unit);
  const level = normalizeLevel(input.level) ?? 'LESSON';
  await validate(db, unit, level, input);
  const id = await scalar<number>(db, sql`
    INSERT INTO lesson_plans(unit, class, subject, teacher, title, scheduled_on, status, level, parent, period,
      reference_start, reference_end, objective, provocation, references_text, warmup, creation, sharing, resources,
      methodology, activities, evaluation, notes, bncc_skills, details, current_version)
    VALUES (${unit}, ${input.classId ?? null}, ${input.subjectId ?? null}, ${input.teacherId ?? null}, ${input.title.trim()},
      ${parseDate(input.scheduledOn)}, 'RASCUNHO', ${level}, ${input.parentId ?? null}, ${input.periodId ?? null},
      ${parseDate(input.referenceStart)}, ${parseDate(input.referenceEnd)}, ${clean(input.objective)}, ${clean(input.provocation)},
      ${clean(input.referencesText)}, ${clean(input.warmup)}, ${clean(input.creation)}, ${clean(input.sharing)},
      ${clean(input.resources)}, ${clean(input.methodology)}, ${clean(input.activities)}, ${clean(input.evaluation)},
      ${clean(input.notes)}, ${JSON.stringify(normalizeSkills(input.bnccSkills))}::jsonb,
      ${JSON.stringify(input.details ?? {})}::jsonb, 1) RETURNING id
  `);
  await syncSkills(db, unit, Number(id), input.bnccSkills);
  await snapshotVersion(db, unit, Number(id));
  return get(db, unit, Number(id));
}

async function updateImpl(db: Database, unit: number, id: number, input: LessonPlanInput): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (current.status === 'ENVIADO' || current.status === 'EM_ANALISE') {
    throw new BusinessError('O planejamento está em análise e não pode ser editado.');
  }
  const level = normalizeLevel(input.level) ?? current.level;
  await validate(db, unit, level, input);
  const nextVersion = current.currentVersion + 1;
  await db.execute(sql`
    UPDATE lesson_plans SET class = ${input.classId ?? null}, subject = ${input.subjectId ?? null},
      teacher = ${input.teacherId ?? null}, title = ${input.title.trim()}, scheduled_on = ${parseDate(input.scheduledOn)},
      level = ${level}, parent = ${input.parentId ?? null}, period = ${input.periodId ?? null},
      reference_start = ${parseDate(input.referenceStart)}, reference_end = ${parseDate(input.referenceEnd)},
      objective = ${clean(input.objective)}, provocation = ${clean(input.provocation)},
      references_text = ${clean(input.referencesText)}, warmup = ${clean(input.warmup)}, creation = ${clean(input.creation)},
      sharing = ${clean(input.sharing)}, resources = ${clean(input.resources)}, methodology = ${clean(input.methodology)},
      activities = ${clean(input.activities)}, evaluation = ${clean(input.evaluation)}, notes = ${clean(input.notes)},
      bncc_skills = ${JSON.stringify(normalizeSkills(input.bnccSkills))}::jsonb,
      details = ${JSON.stringify(input.details ?? current.details ?? {})}::jsonb, current_version = ${nextVersion},
      status = 'RASCUNHO', submitted_at = NULL, returned_at = NULL, reviewed_by = NULL, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  await syncSkills(db, unit, id, input.bnccSkills);
  await snapshotVersion(db, unit, id, nextVersion);
  return get(db, unit, id);
}

async function autosaveImpl(db: Database, unit: number, id: number, input: LessonPlanInput): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (current.status === 'ENVIADO' || current.status === 'EM_ANALISE') {
    throw new BusinessError('O planejamento está em análise e não pode ser editado.');
  }
  const level = normalizeLevel(input.level) ?? current.level;
  await validate(db, unit, level, input);
  await db.execute(sql`
    UPDATE lesson_plans SET class = ${input.classId ?? null}, subject = ${input.subjectId ?? null},
      teacher = ${input.teacherId ?? null}, title = ${input.title.trim()}, scheduled_on = ${parseDate(input.scheduledOn)},
      level = ${level}, parent = ${input.parentId ?? null}, period = ${input.periodId ?? null},
      reference_start = ${parseDate(input.referenceStart)}, reference_end = ${parseDate(input.referenceEnd)},
      objective = ${clean(input.objective)}, provocation = ${clean(input.provocation)},
      references_text = ${clean(input.referencesText)}, warmup = ${clean(input.warmup)}, creation = ${clean(input.creation)},
      sharing = ${clean(input.sharing)}, resources = ${clean(input.resources)}, methodology = ${clean(input.methodology)},
      activities = ${clean(input.activities)}, evaluation = ${clean(input.evaluation)}, notes = ${clean(input.notes)},
      bncc_skills = ${JSON.stringify(normalizeSkills(input.bnccSkills))}::jsonb,
      details = ${JSON.stringify(input.details ?? current.details ?? {})}::jsonb, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  await syncSkills(db, unit, id, input.bnccSkills);
  return get(db, unit, id);
}

async function removeImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireUnit(db, unit);
  const changed = await scalar<number>(db, sql`DELETE FROM lesson_plans WHERE unit = ${unit} AND id = ${id} RETURNING id`);
  if (changed == null) throw new NotFoundError('Planejamento não encontrado nesta unidade.');
}

async function validate(db: Database, unit: number, level: LessonLevel, input: LessonPlanInput): Promise<void> {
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
  if (input.teacherId != null && !(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM people WHERE id = ${input.teacherId} AND unit = ${unit} AND category <> 'Aluno')`))) {
    throw new BusinessError('Educador inválido para esta unidade.');
  }
  if (input.periodId != null && !(await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM academic_periods WHERE id = ${input.periodId} AND unit = ${unit})
  `))) {
    throw new BusinessError('Período letivo inválido para esta unidade.');
  }
  if (level === 'ANNUAL' && input.parentId != null) throw new BusinessError('Planejamento anual não possui planejamento superior.');
  const expected = PARENT_LEVEL[level];
  if (input.parentId != null) {
    if (!expected) throw new BusinessError('Este nível não aceita planejamento superior.');
    const parent = await row<Record<string, unknown>>(db, sql`
      SELECT level FROM lesson_plans WHERE id = ${input.parentId} AND unit = ${unit}
    `);
    if (!parent) throw new BusinessError('Planejamento superior não encontrado nesta unidade.');
    if (String(parent.level) !== expected) throw new BusinessError(`O planejamento superior deve ser do nível ${expected}.`);
  }
  if (input.referenceStart != null && input.referenceEnd != null && input.referenceStart > input.referenceEnd) {
    throw new BusinessError('O fim da referência deve ser posterior ao início.');
  }
}

async function syncSkills(db: Database, unit: number, planId: number, skills: string[] | undefined): Promise<void> {
  await db.execute(sql`DELETE FROM lesson_plan_skills WHERE unit = ${unit} AND plan = ${planId}`);
  for (const code of normalizeSkills(skills)) {
    await db.execute(sql`
      INSERT INTO lesson_plan_skills(unit, plan, code) VALUES (${unit}, ${planId}, ${code})
      ON CONFLICT (plan, code) DO NOTHING
    `);
  }
}

async function snapshotVersion(db: Database, unit: number, planId: number, version: number | null = null, reviewer: string | null = null): Promise<void> {
  await db.execute(sql`
    INSERT INTO lesson_plan_versions(unit, plan, version, snapshot, status, created_by)
    SELECT lp.unit, lp.id, coalesce(${version}::int, lp.current_version), to_jsonb(lp), lp.status, ${reviewer}::uuid
    FROM lesson_plans lp WHERE lp.id = ${planId} AND lp.unit = ${unit}
    ON CONFLICT (plan, version) DO UPDATE SET snapshot = excluded.snapshot, status = excluded.status
  `);
}

async function review(
  db: Database,
  unit: number,
  plan: LessonPlan,
  action: string,
  comment: string,
  reviewer: string | null,
): Promise<void> {
  await db.execute(sql`
    INSERT INTO lesson_plan_reviews(unit, plan, version, action, comment, reviewer)
    VALUES (${unit}, ${plan.id}, ${plan.currentVersion}, ${action}, ${comment}, ${reviewer}::uuid)
  `);
}

async function submitImpl(db: Database, unit: number, id: number, comment = '', reviewer: string | null = null): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (!['RASCUNHO', 'DEVOLVIDO'].includes(current.status)) throw new BusinessError('Apenas rascunhos ou devolvidos podem ser enviados para revisão.');
  await db.execute(sql`
    UPDATE lesson_plans SET status = 'ENVIADO', submitted_at = now(), returned_at = NULL, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  const updated = await get(db, unit, id);
  await snapshotVersion(db, unit, id, updated.currentVersion, reviewer);
  await review(db, unit, updated, 'SUBMIT', clean(comment), reviewer);
  return updated;
}

async function startReviewImpl(db: Database, unit: number, id: number, reviewer: string | null = null): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (current.status !== 'ENVIADO') throw new BusinessError('Apenas planejamentos enviados podem entrar em análise.');
  await db.execute(sql`
    UPDATE lesson_plans SET status = 'EM_ANALISE', reviewed_by = ${reviewer}::uuid, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  const updated = await get(db, unit, id);
  await snapshotVersion(db, unit, id, updated.currentVersion, reviewer);
  await review(db, unit, updated, 'START_REVIEW', '', reviewer);
  return updated;
}

async function approveImpl(db: Database, unit: number, id: number, comment = '', reviewer: string | null = null): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (!['ENVIADO', 'EM_ANALISE'].includes(current.status)) throw new BusinessError('Apenas planejamentos enviados ou em análise podem ser aprovados.');
  await db.execute(sql`
    UPDATE lesson_plans SET status = 'APROVADO', approved_version = current_version, approved_at = now(),
      reviewed_by = ${reviewer}::uuid, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  const updated = await get(db, unit, id);
  await snapshotVersion(db, unit, id, updated.currentVersion, reviewer);
  await review(db, unit, updated, 'APPROVE', clean(comment), reviewer);
  return updated;
}

async function returnForChangesImpl(db: Database, unit: number, id: number, comment: string, reviewer: string | null = null): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (!['ENVIADO', 'EM_ANALISE'].includes(current.status)) throw new BusinessError('Apenas planejamentos enviados ou em análise podem ser devolvidos.');
  if (clean(comment) === '') throw new BusinessError('Informe o motivo da devolução.');
  const nextVersion = current.currentVersion + 1;
  await db.execute(sql`
    UPDATE lesson_plans SET status = 'DEVOLVIDO', returned_at = now(), current_version = ${nextVersion},
      reviewed_by = ${reviewer}::uuid, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  const updated = await get(db, unit, id);
  await snapshotVersion(db, unit, id, nextVersion, reviewer);
  await review(db, unit, updated, 'RETURN', clean(comment), reviewer);
  return updated;
}

async function commentImpl(db: Database, unit: number, id: number, comment: string, reviewer: string | null = null): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (clean(comment) === '') throw new BusinessError('Informe o comentário.');
  await review(db, unit, current, 'COMMENT', clean(comment), reviewer);
  await db.execute(sql`
    INSERT INTO lesson_plan_comments(unit, plan, version, comment, author)
    VALUES (${unit}, ${id}, ${current.currentVersion}, ${clean(comment)}, ${reviewer}::uuid)
  `);
  return current;
}

async function copyImpl(
  db: Database,
  unit: number,
  id: number,
  input: { title?: string; classId?: number | null; subjectId?: number | null; scheduledOn?: string | null } = {},
): Promise<LessonPlan> {
  const source = await get(db, unit, id);
  return createImpl(db, unit, {
    title: input.title?.trim() || `Cópia de ${source.title}`,
    level: source.level,
    parentId: source.parentId,
    periodId: source.periodId,
    classId: input.classId === undefined ? source.classId : input.classId,
    subjectId: input.subjectId === undefined ? source.subjectId : input.subjectId,
    teacherId: source.teacherId,
    scheduledOn: input.scheduledOn === undefined ? source.scheduledOn : input.scheduledOn,
    referenceStart: source.referenceStart,
    referenceEnd: source.referenceEnd,
    objective: source.objective,
    provocation: source.provocation,
    referencesText: source.referencesText,
    warmup: source.warmup,
    creation: source.creation,
    sharing: source.sharing,
    resources: source.resources,
    methodology: source.methodology,
    activities: source.activities,
    evaluation: source.evaluation,
    notes: source.notes,
    bnccSkills: source.bnccSkills,
    details: source.details,
  });
}

export async function versions(db: Database, unit: number, planId: number): Promise<LessonPlanVersion[]> {
  await requirePlan(db, unit, planId);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, version, status, snapshot, created_at "createdAt"
    FROM lesson_plan_versions WHERE unit = ${unit} AND plan = ${planId}
    ORDER BY version
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    version: Number(entry.version),
    status: String(entry.status ?? ''),
    snapshot: (entry.snapshot ?? {}) as Record<string, unknown>,
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

export async function reviews(db: Database, unit: number, planId: number): Promise<LessonPlanReview[]> {
  await requirePlan(db, unit, planId);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, version, action, comment, reviewer, created_at "createdAt"
    FROM lesson_plan_reviews WHERE unit = ${unit} AND plan = ${planId}
    ORDER BY created_at, id
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    version: Number(entry.version),
    action: String(entry.action ?? ''),
    comment: String(entry.comment ?? ''),
    reviewer: entry.reviewer == null ? null : String(entry.reviewer),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

export async function queue(db: Database, unit: number, filter: LessonPlanFilter = {}): Promise<LessonPlan[]> {
  if (filter.status) return list(db, unit, filter);
  const all = await list(db, unit, filter);
  return all.filter((entry) => ['ENVIADO', 'EM_ANALISE', 'DEVOLVIDO'].includes(entry.status));
}

export async function archive(db: Database, unit: number, id: number, reviewer: string | null = null): Promise<LessonPlan> {
  const current = await get(db, unit, id);
  if (current.status === 'ARQUIVADO') return current;
  await db.execute(sql`
    UPDATE lesson_plans SET status = 'ARQUIVADO', reviewed_by = ${reviewer}::uuid, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  const updated = await get(db, unit, id);
  await snapshotVersion(db, unit, id, updated.currentVersion, reviewer);
  await review(db, unit, updated, 'COMMENT', 'Planejamento arquivado.', reviewer);
  return updated;
}

export interface LessonPlanNotification {
  id: number;
  planId: number;
  planTitle: string;
  version: number;
  action: string;
  comment: string;
  createdAt: string | null;
}

export async function notifications(db: Database, unit: number, teacherId: number | null): Promise<LessonPlanNotification[]> {
  if (teacherId == null) return [];
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT r.id, r.plan "planId", lp.title "planTitle", r.version, r.action, r.comment, r.created_at "createdAt"
    FROM lesson_plan_reviews r
    JOIN lesson_plans lp ON lp.id = r.plan AND lp.unit = r.unit
    WHERE r.unit = ${unit} AND lp.teacher = ${teacherId}
      AND r.action IN ('APPROVE','RETURN','COMMENT')
    ORDER BY r.created_at DESC, r.id DESC
    LIMIT 20
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    planId: Number(entry.planId),
    planTitle: String(entry.planTitle ?? ''),
    version: Number(entry.version ?? 0),
    action: String(entry.action ?? ''),
    comment: String(entry.comment ?? ''),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  }));
}

function normalizeLevel(value: unknown): LessonLevel | null {
  const code = clean(value).toUpperCase();
  if (code === '') return null;
  if (!LEVELS.includes(code as LessonLevel)) throw new BusinessError('Nível de planejamento inválido.');
  return code as LessonLevel;
}

function normalizeStatus(value: unknown): string | null {
  const code = clean(value).toUpperCase();
  if (code === '') return null;
  if (code === 'PRONTO') return 'ENVIADO';
  if (code === 'APLICADO') return 'APROVADO';
  if (!STATUSES.includes(code)) throw new BusinessError('Situação do planejamento inválida.');
  return code;
}

function normalizeSkills(skills: string[] | undefined): string[] {
  return [...new Set((skills ?? []).map((skill) => clean(skill)).filter(Boolean))];
}

function parseDate(value: string | null | undefined): string | null {
  if (value == null || value.trim() === '') return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new BusinessError('Data inválida.');
  return text;
}

export const create = withTransaction(createImpl);
export const update = withTransaction(updateImpl);
export const autosave = withTransaction(autosaveImpl);
export const remove = withTransaction(removeImpl);
export const addAttachment = withTransaction(addAttachmentImpl);
export const removeAttachment = withTransaction(removeAttachmentImpl);
export const submit = withTransaction(submitImpl);
export const startReview = withTransaction(startReviewImpl);
export const approve = withTransaction(approveImpl);
export const returnForChanges = withTransaction(returnForChangesImpl);
export const comment = withTransaction(commentImpl);
export const copy = withTransaction(copyImpl);
