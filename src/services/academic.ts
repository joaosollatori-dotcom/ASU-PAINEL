import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly } from '../lib/values';
import { requireUnit } from './network';

const MODES = ['Não definido', 'Notas', 'Frequência', 'Descritivo', 'Sem classificação'];

export interface AcademicYear {
  id: number;
  unit: number;
  name: string;
  periods: number;
  minGrade: number;
  minAttendance: number;
}

export interface SchoolClass {
  id: number;
  unit: number;
  year: number;
  yearName: string;
  name: string;
  groupName: string;
  section: string;
  course: string;
  stage: string;
  grade: string;
  shift: string;
  capacity: number;
  occupied: number;
  available: number;
  evaluationMode: string;
}

export interface Subject {
  id: number;
  unit: number;
  schoolClass: number;
  className: string;
  name: string;
  teacher: number | null;
  teacherName: string;
  evaluationMode: string;
}

export interface YearInput {
  name: string;
  periods: number;
  minGrade: number;
  minAttendance: number;
}

export interface ClassInput {
  year: number;
  name: string;
  section?: string;
  variations?: string[];
  course?: string;
  stage?: string;
  grade?: string;
  shift: string;
  capacity: number;
  evaluationMode?: string;
}

export interface SubjectInput {
  schoolClass: number;
  name: string;
  teacher?: number | null;
  evaluationMode?: string;
}

export async function years(db: Database, unit: number): Promise<AcademicYear[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, periods, min_grade minGrade, min_attendance minAttendance
    FROM years WHERE unit = ${unit} ORDER BY name DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    periods: Number(entry.periods),
    minGrade: Number(entry.mingrade ?? entry.minGrade ?? 0),
    minAttendance: Number(entry.minattendance ?? entry.minAttendance ?? 0),
  }));
}

export async function requireYear(db: Database, unit: number, id: number): Promise<AcademicYear> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, periods, min_grade minGrade, min_attendance minAttendance
    FROM years WHERE unit = ${unit} AND id = ${id}
  `);
  if (!found) throw new NotFoundError('Ano letivo não encontrado.');
  return {
    id: Number(found.id),
    unit: Number(found.unit),
    name: String(found.name ?? ''),
    periods: Number(found.periods),
    minGrade: Number(found.mingrade ?? found.minGrade ?? 0),
    minAttendance: Number(found.minattendance ?? found.minAttendance ?? 0),
  };
}

async function createYearImpl(db: Database, unit: number, input: YearInput): Promise<AcademicYear> {
  await requireUnit(db, unit);
  await ensureUniqueYearName(db, unit, input.name, null);
  const id = await scalar<number>(db, sql`
    INSERT INTO years(unit, name, periods, min_grade, min_attendance)
    VALUES (${unit}, ${input.name.trim()}, ${input.periods}, ${input.minGrade}, ${input.minAttendance}) RETURNING id
  `);
  await syncPeriods(db, unit, Number(id), input.periods);
  return requireYear(db, unit, Number(id));
}

export async function classes(db: Database, unit: number): Promise<SchoolClass[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT c.id, c.unit, c.year, y.name yearName, c.name, c.group_name groupName, c.section,
           c.course, c.stage, c.grade, c.shift, c.capacity, c.evaluation_mode evaluationMode,
           count(e.id) FILTER (WHERE e.status = 'Ativa') occupied,
           greatest(c.capacity - count(e.id) FILTER (WHERE e.status = 'Ativa'), 0) available
    FROM classes c JOIN years y ON y.id = c.year
    LEFT JOIN enrollments e ON e.class = c.id
    WHERE c.unit = ${unit} GROUP BY c.id, y.name ORDER BY y.name DESC, c.group_name, c.section, c.name
  `);
  return rows.map(toClass);
}

function toClass(entry: Record<string, unknown>): SchoolClass {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    year: Number(entry.year),
    yearName: String(entry.yearname ?? entry.yearName ?? ''),
    name: String(entry.name ?? ''),
    groupName: String(entry.groupname ?? entry.groupName ?? entry.name ?? ''),
    section: String(entry.section ?? ''),
    course: String(entry.course ?? ''),
    stage: String(entry.stage ?? ''),
    grade: String(entry.grade ?? ''),
    shift: String(entry.shift ?? ''),
    capacity: Number(entry.capacity),
    occupied: Number(entry.occupied ?? 0),
    available: Number(entry.available ?? 0),
    evaluationMode: String(entry.evaluationmode ?? entry.evaluationMode ?? 'Não definido'),
  };
}

export async function requireClass(db: Database, unit: number, id: number): Promise<SchoolClass> {
  const found = (await classes(db, unit)).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Turma não encontrada.');
  return found;
}

async function createClassImpl(db: Database, unit: number, input: ClassInput): Promise<SchoolClass> {
  const year = await requireYear(db, unit, input.year);
  const { groupName, section: baseSection } = classParts(input.name, input.variations?.length ? '' : input.section);
  const requested = (input.variations?.length ? input.variations : baseSection ? [baseSection] : [''])
    .map((value) => clean(value))
    .filter((value, index, list) => value !== '' || list.length === 1);
  const sections = [...new Map(requested.map((value) => value.trim()).filter(Boolean).map((value) => [value.toLocaleLowerCase('pt-BR'), value])).values()];
  if (sections.length === 0) sections.push('');
  const mode = input.evaluationMode == null || input.evaluationMode.trim() === '' ? 'Não definido' : normalizeMode(input.evaluationMode);
  let firstId: number | null = null;
  for (const section of sections) {
    const displayName = section ? `${groupName} ${section}` : groupName;
    await ensureUniqueClassName(db, unit, year.id, displayName, null);
    const id = await scalar<number>(db, sql`
      INSERT INTO classes(unit, year, name, group_name, section, course, stage, grade, shift, capacity, evaluation_mode)
      VALUES (${unit}, ${year.id}, ${displayName}, ${groupName}, ${section}, ${clean(input.course)}, ${clean(input.stage)},
        ${clean(input.grade)}, ${input.shift.trim()}, ${input.capacity}, ${mode}) RETURNING id
    `);
    firstId ??= Number(id);
  }
  return requireClass(db, unit, firstId!);
}

export async function subjects(db: Database, unit: number, classId: number | null): Promise<Subject[]> {
  await requireUnit(db, unit);
  const filter = classId == null ? sql`` : sql` AND s.class = ${classId}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT s.id, s.unit, s.class schoolClass, c.name className, s.name, s.teacher,
           coalesce(p.name, '') teacherName, s.evaluation_mode evaluationMode
    FROM subjects s JOIN classes c ON c.id = s.class LEFT JOIN people p ON p.id = s.teacher
    WHERE s.unit = ${unit} ${filter} ORDER BY c.name, s.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    schoolClass: Number(entry.schoolclass ?? entry.schoolClass),
    className: String(entry.classname ?? entry.className ?? ''),
    name: String(entry.name ?? ''),
    teacher: entry.teacher == null ? null : Number(entry.teacher),
    teacherName: String(entry.teachername ?? entry.teacherName ?? ''),
    evaluationMode: String(entry.evaluationmode ?? entry.evaluationMode ?? 'Não definido'),
  }));
}

async function createSubjectImpl(db: Database, unit: number, input: SubjectInput): Promise<Subject> {
  const schoolClass = await requireClass(db, unit, input.schoolClass);
  await validateTeacher(db, unit, input.teacher ?? null);
  const mode = normalizeMode(
    input.evaluationMode == null || input.evaluationMode.trim() === '' ? schoolClass.evaluationMode : input.evaluationMode,
  );
  const id = await scalar<number>(db, sql`
    INSERT INTO subjects(unit, class, name, teacher, evaluation_mode)
    VALUES (${unit}, ${input.schoolClass}, ${input.name.trim()}, ${input.teacher ?? null}, ${mode}) RETURNING id
  `);
  return (await subjects(db, unit, input.schoolClass)).find((entry) => entry.id === Number(id))!;
}

async function updateYearImpl(db: Database, unit: number, id: number, input: YearInput): Promise<AcademicYear> {
  await requireYear(db, unit, id);
  await ensureUniqueYearName(db, unit, input.name, id);
  const outside = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM marks m JOIN enrollments e ON e.id = m.enrollment
    WHERE e.unit = ${unit} AND e.year = ${id} AND m.period > ${input.periods})
  `);
  if (outside) throw new BusinessError('Há lançamentos em etapas que seriam removidas.');
  await db.execute(sql`
    UPDATE years SET name = ${input.name.trim()}, periods = ${input.periods}, min_grade = ${input.minGrade},
      min_attendance = ${input.minAttendance} WHERE id = ${id} AND unit = ${unit}
  `);
  await syncPeriods(db, unit, id, input.periods);
  return requireYear(db, unit, id);
}

async function updateClassImpl(db: Database, unit: number, id: number, input: ClassInput): Promise<SchoolClass> {
  const current = await requireClass(db, unit, id);
  await requireYear(db, unit, input.year);
  const { groupName, section } = classParts(input.name, input.section);
  const displayName = section ? `${groupName} ${section}` : groupName;
  await ensureUniqueClassName(db, unit, input.year, displayName, id);
  if (input.capacity < current.occupied) throw new BusinessError('Capacidade inferior ao número de inscrições ativas.');
  if (input.year !== current.year && (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM enrollments WHERE class = ${id})`))) {
    throw new BusinessError('Uma turma com inscrições não pode mudar de período.');
  }
  const mode =
    input.evaluationMode == null || input.evaluationMode.trim() === ''
      ? current.evaluationMode
      : normalizeMode(input.evaluationMode);
  await db.execute(sql`
    UPDATE classes SET year = ${input.year}, name = ${displayName}, group_name = ${groupName}, section = ${section},
      course = ${clean(input.course)}, stage = ${clean(input.stage)}, grade = ${clean(input.grade)},
      shift = ${input.shift.trim()}, capacity = ${input.capacity}, evaluation_mode = ${mode}
    WHERE id = ${id} AND unit = ${unit}
  `);
  return requireClass(db, unit, id);
}

async function updateSubjectImpl(db: Database, unit: number, id: number, input: SubjectInput): Promise<Subject> {
  const current = (await subjects(db, unit, null)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Matéria não encontrada.');
  await requireClass(db, unit, input.schoolClass);
  await validateTeacher(db, unit, input.teacher ?? null);
  if (current.schoolClass !== input.schoolClass && (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM marks WHERE subject = ${id})`))) {
    throw new BusinessError('Uma matéria com lançamentos não pode mudar de turma.');
  }
  const mode = normalizeMode(
    input.evaluationMode == null || input.evaluationMode.trim() === '' ? current.evaluationMode : input.evaluationMode,
  );
  await db.execute(sql`
    UPDATE subjects SET name = ${input.name.trim()}, class = ${input.schoolClass}, teacher = ${input.teacher ?? null},
      evaluation_mode = ${mode} WHERE id = ${id} AND unit = ${unit}
  `);
  return (await subjects(db, unit, null)).find((entry) => entry.id === id)!;
}

async function deleteClassImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireClass(db, unit, id);
  const enrollments = Number(await scalar<number>(db, sql`SELECT count(*) FROM enrollments WHERE class = ${id}`));
  if (enrollments > 0) throw new BusinessError('Não é possível excluir uma turma com matrículas. Cancele ou transfira as matrículas primeiro.');
  await db.execute(sql`DELETE FROM meeting_attendance_history WHERE meeting IN (SELECT id FROM meetings WHERE class = ${id})`);
  await db.execute(sql`DELETE FROM meeting_attendance WHERE meeting IN (SELECT id FROM meetings WHERE class = ${id})`);
  await db.execute(sql`DELETE FROM meetings WHERE class = ${id}`);
  await db.execute(sql`UPDATE enrollment_applications SET desired_class = NULL WHERE desired_class = ${id}`);
  await db.execute(sql`UPDATE reenrollment_invitations SET destination_class = NULL WHERE destination_class = ${id}`);
  await db.execute(sql`DELETE FROM closures WHERE class = ${id}`);
  await db.execute(sql`DELETE FROM subjects WHERE class = ${id} AND unit = ${unit}`);
  await db.execute(sql`DELETE FROM classes WHERE id = ${id} AND unit = ${unit}`);
}

async function deleteYearImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireYear(db, unit, id);
  const classCount = Number(await scalar<number>(db, sql`SELECT count(*) FROM classes WHERE year = ${id} AND unit = ${unit}`));
  if (classCount > 0) throw new BusinessError('Não é possível excluir um ano letivo com turmas cadastradas. Exclua as turmas primeiro.');
  const enrollments = Number(await scalar<number>(db, sql`SELECT count(*) FROM enrollments WHERE year = ${id} AND unit = ${unit}`));
  if (enrollments > 0) throw new BusinessError('Não é possível excluir um ano letivo com matrículas registradas.');
  const applications = Number(await scalar<number>(db, sql`SELECT count(*) FROM enrollment_applications WHERE year = ${id} AND unit = ${unit}`));
  if (applications > 0) throw new BusinessError('Não é possível excluir um ano letivo com inscrições registradas.');
  await db.execute(sql`DELETE FROM years WHERE id = ${id} AND unit = ${unit}`);
}

function classParts(name: string, section: string | undefined): { groupName: string; section: string } {
  const group = name.trim();
  const explicit = clean(section);
  if (explicit) return { groupName: group, section: explicit };
  const trailing = group.match(/^(.*\S)\s+([A-Za-z])$/);
  return trailing ? { groupName: trailing[1], section: trailing[2].toUpperCase() } : { groupName: group, section: '' };
}

async function ensureUniqueClassName(db: Database, unit: number, yearId: number, name: string, excludeId: number | null): Promise<void> {
  const exclude = excludeId == null ? sql`` : sql` AND id <> ${excludeId}`;
  const found = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM classes WHERE unit = ${unit} AND year = ${yearId} AND lower(name) = lower(${name.trim()})${exclude})
  `);
  if (found) throw new BusinessError('Já existe uma turma com esse nome neste ano letivo.');
}

async function ensureUniqueYearName(db: Database, unit: number, name: string, excludeId: number | null): Promise<void> {
  const exclude = excludeId == null ? sql`` : sql` AND id <> ${excludeId}`;
  const found = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM years WHERE unit = ${unit} AND lower(name) = lower(${name.trim()})${exclude})
  `);
  if (found) throw new BusinessError('Já existe um ano letivo com esse nome nesta unidade.');
}

function normalizeMode(value: string): string {
  const selected = value == null ? 'Não definido' : value;
  if (!MODES.includes(selected)) throw new BusinessError('Modalidade de acompanhamento inválida.');
  return selected;
}

async function validateTeacher(db: Database, unit: number, teacher: number | null): Promise<void> {
  if (teacher == null) return;
  const valid = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM people WHERE id = ${teacher} AND unit = ${unit}
      AND (category = 'Professor' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = people.id AND pr.role = 'Professor')))
  `);
  if (!valid) throw new BusinessError('Selecione um professor da unidade.');
}

export const createYear = withTransaction(createYearImpl);
export const createClass = withTransaction(createClassImpl);
export const createSubject = withTransaction(createSubjectImpl);
export const updateYear = withTransaction(updateYearImpl);
export const updateClass = withTransaction(updateClassImpl);
export const updateSubject = withTransaction(updateSubjectImpl);
export const deleteClass = withTransaction(deleteClassImpl);
export const deleteYear = withTransaction(deleteYearImpl);

export interface CalendarEvent {
  date: string;
  endDate: string;
  time: string;
  title: string;
  type: string;
  classIds: number[];
  description: string;
}

export interface AcademicPeriod {
  id: number;
  unit: number;
  year: number;
  name: string;
  position: number;
  kind: string;
  startsOn: string | null;
  endsOn: string | null;
}

export interface AcademicCalendar {
  id: number;
  unit: number;
  year: number;
  name: string;
  startsOn: string | null;
  endsOn: string | null;
  events: CalendarEvent[];
  active: boolean;
}

export interface ClassSchedule {
  id: number;
  unit: number;
  classId: number;
  className: string;
  subjectId: number;
  subjectName: string;
  teacherId: number | null;
  teacherName: string;
  weekday: number;
  startsAt: string;
  endsAt: string;
  room: string;
  active: boolean;
}

export interface ScheduledLesson {
  id: number;
  unit: number;
  classId: number;
  className: string;
  subjectId: number;
  subjectName: string;
  teacherId: number | null;
  teacherName: string;
  lessonDate: string;
  startsAt: string | null;
  endsAt: string | null;
  status: string;
  planId: number | null;
  planStatus: string;
  planTitle: string;
}

function periodName(position: number, total: number): { name: string; kind: string } {
  if (total === 4) return { name: `${position}º Bimestre`, kind: 'BIMESTRE' };
  if (total === 3) return { name: `${position}º Trimestre`, kind: 'TRIMESTRE' };
  if (total === 2) return { name: `${position}º Semestre`, kind: 'SEMESTRE' };
  return { name: `${position}ª Etapa`, kind: 'ETAPA' };
}

export async function syncPeriods(db: Database, unit: number, year: number, total: number): Promise<void> {
  for (let position = 1; position <= total; position += 1) {
    const { name, kind } = periodName(position, total);
    await db.execute(sql`
      INSERT INTO academic_periods(unit, year, name, position, kind)
      VALUES (${unit}, ${year}, ${name}, ${position}, ${kind})
      ON CONFLICT (year, position) DO UPDATE SET name = excluded.name, kind = excluded.kind
    `);
  }
  await db.execute(sql`DELETE FROM academic_periods WHERE unit = ${unit} AND year = ${year} AND position > ${total}`);
}

export async function periods(db: Database, unit: number, year: number | null = null): Promise<AcademicPeriod[]> {
  await requireUnit(db, unit);
  const filter = year == null ? sql`` : sql` AND p.year = ${year}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT p.id, p.unit, p.year, p.name, p.position, p.kind, p.starts_on "startsOn", p.ends_on "endsOn"
    FROM academic_periods p WHERE p.unit = ${unit} ${filter}
    ORDER BY p.year DESC, p.position
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    year: Number(entry.year),
    name: String(entry.name ?? ''),
    position: Number(entry.position),
    kind: String(entry.kind ?? ''),
    startsOn: dateOnly(entry.startsOn),
    endsOn: dateOnly(entry.endsOn),
  }));
}

export async function createPeriod(
  db: Database,
  unit: number,
  input: { year: number; name: string; startsOn: string; endsOn: string },
): Promise<AcademicPeriod> {
  const year = await scalar<number>(db, sql`SELECT id FROM years WHERE id = ${input.year} AND unit = ${unit}`);
  if (year == null) throw new BusinessError('Ano letivo inválido para esta unidade.');
  const position = await scalar<number>(db, sql`SELECT COALESCE(MAX(position), 0) + 1 FROM academic_periods WHERE unit = ${unit} AND year = ${input.year}`);
  await db.execute(sql`
    INSERT INTO academic_periods(unit, year, name, position, kind, starts_on, ends_on)
    VALUES (${unit}, ${input.year}, ${input.name.trim()}, ${Number(position ?? 1)}, 'ETAPA', ${input.startsOn}, ${input.endsOn})
  `);
  return (await periods(db, unit, input.year)).find((entry) => entry.name === input.name.trim() && entry.startsOn === input.startsOn)!;
}

export async function updatePeriod(
  db: Database,
  unit: number,
  id: number,
  input: { name?: string; startsOn?: string | null; endsOn?: string | null },
): Promise<AcademicPeriod> {
  const found = (await periods(db, unit)).find((entry) => entry.id === id);
  if (!found) throw new NotFoundError('Período letivo não encontrado.');
  await db.execute(sql`
    UPDATE academic_periods SET name = ${input.name?.trim() || found.name},
      starts_on = ${input.startsOn ?? found.startsOn}, ends_on = ${input.endsOn ?? found.endsOn}
    WHERE id = ${id} AND unit = ${unit}
  `);
  return (await periods(db, unit)).find((entry) => entry.id === id)!;
}

export async function removePeriod(db: Database, unit: number, id: number): Promise<void> {
  const changed = await scalar<number>(db, sql`DELETE FROM academic_periods WHERE id = ${id} AND unit = ${unit} RETURNING id`);
  if (changed == null) throw new NotFoundError('Período letivo não encontrado.');
}

export async function calendars(db: Database, unit: number, year: number | null = null): Promise<AcademicCalendar[]> {
  await requireUnit(db, unit);
  const filter = year == null ? sql`` : sql` AND c.year = ${year}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT c.id, c.unit, c.year, c.name, c.starts_on "startsOn", c.ends_on "endsOn", c.events, c.active
    FROM academic_calendars c WHERE c.unit = ${unit} ${filter}
    ORDER BY c.year DESC, c.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    year: Number(entry.year),
    name: String(entry.name ?? ''),
    startsOn: dateOnly(entry.startsOn),
    endsOn: dateOnly(entry.endsOn),
    events: Array.isArray(entry.events) ? (entry.events as AcademicCalendar['events']) : [],
    active: Boolean(entry.active),
  }));
}

async function normalizeCalendarEvents(db: Database, unit: number, events: Partial<CalendarEvent>[] | undefined): Promise<CalendarEvent[]> {
  const allowed = new Set(['AULA', 'FERIADO', 'RECESSO', 'REUNIAO', 'AVALIACAO', 'EVENTO_INSTITUCIONAL', 'ATIVIDADE_ESPECIAL']);
  const normalized: CalendarEvent[] = [];
  for (const event of events ?? []) {
    const date = String(event.date ?? '').slice(0, 10);
    const title = String(event.title ?? '').trim();
    if (!date || !title) continue;
    const classIds = Array.isArray(event.classIds) ? event.classIds.map(Number).filter((id) => Number.isFinite(id) && id > 0) : [];
    if (classIds.length) {
      const found = await query<Record<string, unknown>>(db, sql`
        SELECT id FROM classes WHERE unit = ${unit} AND id IN (${sql.join(classIds.map((id) => sql`${id}`), sql`, `)})
      `);
      if (found.length !== classIds.length) throw new BusinessError('Uma das turmas do evento não pertence à unidade.');
    }
    normalized.push({
      date,
      endDate: String(event.endDate ?? date).slice(0, 10),
      time: String(event.time ?? '00:00').slice(0, 5),
      title,
      type: allowed.has(String(event.type ?? '').toUpperCase()) ? String(event.type).toUpperCase() : 'EVENTO_INSTITUCIONAL',
      classIds,
      description: String(event.description ?? ''),
    });
  }
  return normalized;
}

export async function saveCalendar(
  db: Database,
  unit: number,
  input: {
    year: number;
    name: string;
    startsOn?: string | null;
    endsOn?: string | null;
    events?: Partial<CalendarEvent>[];
    active?: boolean;
  },
): Promise<AcademicCalendar> {
  await requireYear(db, unit, input.year);
  if (!input.name || input.name.trim() === '') throw new BusinessError('Informe o nome do calendário.');
  const events = await normalizeCalendarEvents(db, unit, input.events);
  await db.execute(sql`
    INSERT INTO academic_calendars(unit, year, name, starts_on, ends_on, events, active)
    VALUES (${unit}, ${input.year}, ${input.name.trim()}, ${input.startsOn ?? null}, ${input.endsOn ?? null},
      ${JSON.stringify(events)}::jsonb, ${input.active !== false})
    ON CONFLICT (year, name) DO UPDATE SET starts_on = excluded.starts_on, ends_on = excluded.ends_on,
      events = excluded.events, active = excluded.active, updated_at = now()
  `);
  return (await calendars(db, unit, input.year)).find((entry) => entry.name === input.name.trim())!;
}

export async function updateCalendar(
  db: Database,
  unit: number,
  id: number,
  input: {
    year: number;
    name: string;
    startsOn: string;
    endsOn: string;
    events: Partial<CalendarEvent>[];
    active?: boolean;
  },
): Promise<AcademicCalendar> {
  const current = (await calendars(db, unit)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Calendário não encontrado.');
  await requireYear(db, unit, input.year);
  if (!input.name || input.name.trim() === '') throw new BusinessError('Informe o nome do calendário.');
  const events = await normalizeCalendarEvents(db, unit, input.events);
  await db.execute(sql`
    UPDATE academic_calendars SET year = ${input.year}, name = ${input.name.trim()}, starts_on = ${input.startsOn},
      ends_on = ${input.endsOn}, events = ${JSON.stringify(events)}::jsonb, active = ${input.active !== false}, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  return (await calendars(db, unit)).find((entry) => entry.id === id)!;
}

export async function removeCalendar(db: Database, unit: number, id: number): Promise<void> {
  const changed = await scalar<number>(db, sql`DELETE FROM academic_calendars WHERE id = ${id} AND unit = ${unit} RETURNING id`);
  if (changed == null) throw new NotFoundError('Calendário não encontrado.');
}

export async function schedules(db: Database, unit: number, classId: number | null = null): Promise<ClassSchedule[]> {
  await requireUnit(db, unit);
  const filter = classId == null ? sql`` : sql` AND cs.class = ${classId}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT cs.id, cs.unit, cs.class "classId", c.name "className", cs.subject "subjectId", s.name "subjectName",
           coalesce(cs.subject, 0) subject_placeholder, s.teacher "teacherId", coalesce(p.name, '') "teacherName",
           cs.weekday, cs.starts_at "startsAt", cs.ends_at "endsAt", cs.room, cs.active
    FROM class_schedules cs JOIN classes c ON c.id = cs.class JOIN subjects s ON s.id = cs.subject
    LEFT JOIN people p ON p.id = s.teacher
    WHERE cs.unit = ${unit} ${filter}
    ORDER BY cs.weekday, cs.starts_at, c.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    classId: Number(entry.classId),
    className: String(entry.className ?? ''),
    subjectId: Number(entry.subjectId),
    subjectName: String(entry.subjectName ?? ''),
    teacherId: entry.teacherId == null ? null : Number(entry.teacherId),
    teacherName: String(entry.teacherName ?? ''),
    weekday: Number(entry.weekday),
    startsAt: String(entry.startsAt ?? '').slice(0, 5),
    endsAt: String(entry.endsAt ?? '').slice(0, 5),
    room: String(entry.room ?? ''),
    active: Boolean(entry.active),
  }));
}

async function assertScheduleConflicts(
  db: Database,
  unit: number,
  input: { classId: number; subjectId: number; weekday: number; startsAt: string; endsAt: string },
  ignoreId: number | null = null,
): Promise<void> {
  const classConflict = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM class_schedules cs
      WHERE cs.unit = ${unit} AND cs.class = ${input.classId} AND cs.weekday = ${input.weekday}
        AND (${ignoreId}::bigint IS NULL OR cs.id <> ${ignoreId}::bigint)
        AND cs.starts_at < ${input.endsAt}::time AND cs.ends_at > ${input.startsAt}::time)
  `);
  if (classConflict) throw new BusinessError('A turma já possui uma aula nesse horário.');

  const teacher = await scalar<number>(db, sql`SELECT teacher FROM subjects WHERE id = ${input.subjectId} AND unit = ${unit}`);
  if (teacher != null) {
    const teacherConflict = await exists(db, sql`
      SELECT EXISTS(SELECT 1 FROM class_schedules cs JOIN subjects s ON s.id = cs.subject
        WHERE cs.unit = ${unit} AND s.teacher = ${teacher} AND cs.weekday = ${input.weekday}
          AND (${ignoreId}::bigint IS NULL OR cs.id <> ${ignoreId}::bigint)
          AND cs.starts_at < ${input.endsAt}::time AND cs.ends_at > ${input.startsAt}::time)
    `);
    if (teacherConflict) throw new BusinessError('O educador já possui uma aula nesse horário.');
  }
}

async function validateScheduleInput(
  db: Database,
  unit: number,
  input: { classId: number; subjectId: number; weekday: number; startsAt: string; endsAt: string },
): Promise<void> {
  await requireClass(db, unit, input.classId);
  const subject = (await subjects(db, unit, input.classId)).find((entry) => entry.id === input.subjectId);
  if (!subject) throw new BusinessError('Matéria não pertence à turma selecionada.');
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7) throw new BusinessError('Dia da semana inválido.');
  if (!/^\d{2}:\d{2}$/.test(input.startsAt) || !/^\d{2}:\d{2}$/.test(input.endsAt)) throw new BusinessError('Horário inválido.');
  if (input.endsAt <= input.startsAt) throw new BusinessError('O fim do horário deve ser posterior ao início.');
}

export async function saveSchedule(
  db: Database,
  unit: number,
  input: { classId: number; subjectId: number; weekday: number; startsAt: string; endsAt: string; room?: string; active?: boolean },
): Promise<ClassSchedule> {
  const startsAt = clean(input.startsAt);
  const endsAt = clean(input.endsAt);
  await validateScheduleInput(db, unit, { ...input, startsAt, endsAt });
  const existing = await scalar<number>(db, sql`
    SELECT id FROM class_schedules WHERE class = ${input.classId} AND subject = ${input.subjectId}
      AND weekday = ${input.weekday} AND starts_at = ${startsAt}::time LIMIT 1
  `);
  await assertScheduleConflicts(db, unit, { ...input, startsAt, endsAt }, existing == null ? null : Number(existing));
  await db.execute(sql`
    INSERT INTO class_schedules(unit, class, subject, weekday, starts_at, ends_at, room, active)
    VALUES (${unit}, ${input.classId}, ${input.subjectId}, ${input.weekday}, ${startsAt}::time, ${endsAt}::time,
      ${clean(input.room)}, ${input.active !== false})
    ON CONFLICT (class, subject, weekday, starts_at) DO UPDATE SET ends_at = excluded.ends_at,
      room = excluded.room, active = excluded.active
  `);
  return (await schedules(db, unit, input.classId)).find((entry) =>
    entry.subjectId === input.subjectId && entry.weekday === input.weekday && entry.startsAt === startsAt,
  )!;
}

export async function updateSchedule(
  db: Database,
  unit: number,
  id: number,
  input: { classId: number; subjectId: number; weekday: number; startsAt: string; endsAt: string; room?: string; active?: boolean },
): Promise<ClassSchedule> {
  const current = (await schedules(db, unit)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Horário não encontrado.');
  const startsAt = clean(input.startsAt);
  const endsAt = clean(input.endsAt);
  await validateScheduleInput(db, unit, { ...input, startsAt, endsAt });
  await assertScheduleConflicts(db, unit, { ...input, startsAt, endsAt }, id);
  await db.execute(sql`
    UPDATE class_schedules SET class = ${input.classId}, subject = ${input.subjectId}, weekday = ${input.weekday},
      starts_at = ${startsAt}::time, ends_at = ${endsAt}::time, room = ${clean(input.room)}, active = ${input.active !== false}
    WHERE unit = ${unit} AND id = ${id}
  `);
  return (await schedules(db, unit, input.classId)).find((entry) => entry.id === id)!;
}

export async function removeSchedule(db: Database, unit: number, id: number): Promise<void> {
  const changed = await scalar<number>(db, sql`DELETE FROM class_schedules WHERE id = ${id} AND unit = ${unit} RETURNING id`);
  if (changed == null) throw new NotFoundError('Horário não encontrado.');
}

export async function updateScheduledLesson(
  db: Database,
  unit: number,
  id: number,
  input: { status?: string; planId?: number | null },
): Promise<ScheduledLesson> {
  const current = (await scheduledLessons(db, unit)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Aula programada não encontrada.');
  const status = input.status == null ? current.status : String(input.status).toUpperCase();
  if (!['PLANEJADA', 'REALIZADA', 'CANCELADA'].includes(status)) throw new BusinessError('Situação da aula inválida.');
  await db.execute(sql`
    UPDATE scheduled_lessons SET status = ${status}, plan = ${input.planId === undefined ? current.planId : input.planId}
    WHERE unit = ${unit} AND id = ${id}
  `);
  return (await scheduledLessons(db, unit)).find((entry) => entry.id === id)!;
}

export async function scheduledLessons(
  db: Database,
  unit: number,
  filter: { from?: string | null; to?: string | null; teacherId?: number | null; classId?: number | null; subjectId?: number | null; status?: string | null } = {},
): Promise<ScheduledLesson[]> {
  await requireUnit(db, unit);
  const from = filter.from ?? null;
  const to = filter.to ?? null;
  const teacher = filter.teacherId ?? null;
  const classId = filter.classId ?? null;
  const subjectId = filter.subjectId ?? null;
  const status = filter.status == null || filter.status === '' ? null : filter.status.toUpperCase();
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT sl.id, sl.unit, sl.class "classId", c.name "className", sl.subject "subjectId", s.name "subjectName",
           sl.teacher "teacherId", coalesce(p.name, '') "teacherName", sl.lesson_date "lessonDate",
           sl.starts_at "startsAt", sl.ends_at "endsAt", sl.status, sl.plan "planId",
           coalesce(lp.status, '') "planStatus", coalesce(lp.title, '') "planTitle"
    FROM scheduled_lessons sl
    JOIN classes c ON c.id = sl.class AND c.unit = sl.unit
    JOIN subjects s ON s.id = sl.subject AND s.unit = sl.unit
    LEFT JOIN people p ON p.id = sl.teacher
    LEFT JOIN lesson_plans lp ON lp.id = sl.plan AND lp.unit = sl.unit
    WHERE sl.unit = ${unit}
      AND (${from}::date IS NULL OR sl.lesson_date >= ${from}::date)
      AND (${to}::date IS NULL OR sl.lesson_date <= ${to}::date)
      AND (${teacher}::int IS NULL OR sl.teacher = ${teacher}::int)
      AND (${classId}::int IS NULL OR sl.class = ${classId}::int)
      AND (${subjectId}::int IS NULL OR sl.subject = ${subjectId}::int)
      AND (${status}::text IS NULL OR sl.status = ${status}::text)
    ORDER BY sl.lesson_date, sl.starts_at, c.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    classId: Number(entry.classId),
    className: String(entry.className ?? ''),
    subjectId: Number(entry.subjectId),
    subjectName: String(entry.subjectName ?? ''),
    teacherId: entry.teacherId == null ? null : Number(entry.teacherId),
    teacherName: String(entry.teacherName ?? ''),
    lessonDate: dateOnly(entry.lessonDate) ?? '',
    startsAt: entry.startsAt == null ? null : String(entry.startsAt).slice(0, 5),
    endsAt: entry.endsAt == null ? null : String(entry.endsAt).slice(0, 5),
    status: String(entry.status ?? ''),
    planId: entry.planId == null ? null : Number(entry.planId),
    planStatus: String(entry.planStatus ?? ''),
    planTitle: String(entry.planTitle ?? ''),
  }));
}

export async function generateScheduledLessons(
  db: Database,
  unit: number,
  classId: number,
  from: string,
  to: string,
): Promise<ScheduledLesson[]> {
  await requireClass(db, unit, classId);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT cs.id, cs.subject, cs.weekday, cs.starts_at "startsAt", cs.ends_at "endsAt", s.teacher
    FROM class_schedules cs JOIN subjects s ON s.id = cs.subject
    WHERE cs.unit = ${unit} AND cs.class = ${classId} AND cs.active
  `);
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new BusinessError('Intervalo de datas inválido.');
  const calendarRows = await query<Record<string, unknown>>(db, sql`
    SELECT starts_on "startsOn", ends_on "endsOn", events
    FROM academic_calendars
    WHERE unit = ${unit} AND active
      AND starts_on <= ${to}::date AND ends_on >= ${from}::date
  `);
  const calendarsForRange = calendarRows.map((entry) => ({
    startsOn: dateOnly(entry.startsOn) ?? '',
    endsOn: dateOnly(entry.endsOn) ?? '',
    events: Array.isArray(entry.events) ? entry.events as Record<string, unknown>[] : [],
  }));
  const nonSchoolDay = (lessonDate: string): boolean => {
    const inCalendar = calendarsForRange.some((calendar) => calendar.startsOn <= lessonDate && calendar.endsOn >= lessonDate);
    if (calendarsForRange.length && !inCalendar) return true;
    return calendarsForRange.some((calendar) => calendar.events.some((event) => {
      const type = String(event.type ?? '').toUpperCase();
      if (!['FERIADO', 'RECESSO'].includes(type)) return false;
      const startDate = String(event.date ?? '').slice(0, 10);
      const endDate = String(event.endDate ?? startDate).slice(0, 10);
      return startDate <= lessonDate && endDate >= lessonDate;
    }));
  };
  for (const schedule of rows) {
    const weekday = Number(schedule.weekday);
    for (const day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
      const isoWeekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
      if (isoWeekday !== weekday) continue;
      const lessonDate = day.toISOString().slice(0, 10);
      if (nonSchoolDay(lessonDate)) continue;
      await db.execute(sql`
        INSERT INTO scheduled_lessons(unit, class, subject, teacher, schedule, lesson_date, starts_at, ends_at)
        VALUES (${unit}, ${classId}, ${Number(schedule.subject)}, ${schedule.teacher ?? null}, ${Number(schedule.id)},
          ${lessonDate}, ${schedule.startsAt}::time, ${schedule.endsAt}::time)
        ON CONFLICT (class, subject, lesson_date, starts_at) DO NOTHING
      `);
    }
  }
  return scheduledLessons(db, unit, { classId, from, to });
}
