import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly } from '../lib/values';
import { requireUnit } from './network';


export interface AcademicYear {
  id: number;
  unit: number;
  name: string;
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
  evaluationModes: string[];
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
  evaluationModes: string[];
}

export interface YearInput {
  name: string;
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
  evaluationModes?: string[];
}

export interface SubjectInput {
  schoolClass: number;
  name: string;
  teacher?: number | null;
  evaluationMode?: string;
  evaluationModes?: string[];
}

export async function years(db: Database, unit: number): Promise<AcademicYear[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, min_grade minGrade, min_attendance minAttendance
    FROM years WHERE unit = ${unit} ORDER BY name DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    minGrade: Number(entry.mingrade ?? entry.minGrade ?? 0),
    minAttendance: Number(entry.minattendance ?? entry.minAttendance ?? 0),
  }));
}

export async function requireYear(db: Database, unit: number, id: number): Promise<AcademicYear> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, min_grade minGrade, min_attendance minAttendance
    FROM years WHERE unit = ${unit} AND id = ${id}
  `);
  if (!found) throw new NotFoundError('Ano letivo não encontrado.');
  return {
    id: Number(found.id),
    unit: Number(found.unit),
    name: String(found.name ?? ''),
    minGrade: Number(found.mingrade ?? found.minGrade ?? 0),
    minAttendance: Number(found.minattendance ?? found.minAttendance ?? 0),
  };
}

async function createYearImpl(db: Database, unit: number, input: YearInput): Promise<AcademicYear> {
  await requireUnit(db, unit);
  await ensureUniqueYearName(db, unit, input.name, null);
  const id = await scalar<number>(db, sql`
    INSERT INTO years(unit, name, min_grade, min_attendance)
    VALUES (${unit}, ${input.name.trim()}, ${input.minGrade}, ${input.minAttendance}) RETURNING id
  `);
  return requireYear(db, unit, Number(id));
}

export async function classes(db: Database, unit: number): Promise<SchoolClass[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT c.id, c.unit, c.year, y.name yearName, c.name, c.group_name groupName, c.section,
           c.course, c.stage, c.grade, c.shift, c.capacity, c.evaluation_mode evaluationMode,
           count(e.id) FILTER (WHERE e.status = 'Ativa') occupied,
           greatest(c.capacity - count(e.id) FILTER (WHERE e.status = 'Ativa'), 0) available
    FROM classes c JOIN years y ON y.id = c.year AND y.unit = c.unit
    LEFT JOIN enrollments e ON e.class = c.id AND e.unit = c.unit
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
    evaluationModes: splitModes(String(entry.evaluationmode ?? entry.evaluationMode ?? 'Não definido')),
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
  const mode = normalizeModes(input.evaluationModes, input.evaluationMode).join(', ');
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
    FROM subjects s JOIN classes c ON c.id = s.class AND c.unit = s.unit
    LEFT JOIN people p ON p.id = s.teacher AND p.unit = s.unit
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
    evaluationModes: splitModes(String(entry.evaluationmode ?? entry.evaluationMode ?? 'Não definido')),
  }));
}

async function createSubjectImpl(db: Database, unit: number, input: SubjectInput): Promise<Subject> {
  const schoolClass = await requireClass(db, unit, input.schoolClass);
  await validateTeacher(db, unit, input.teacher ?? null);
  const mode = normalizeModes(input.evaluationModes, input.evaluationMode || schoolClass.evaluationMode).join(', ');
  const id = await scalar<number>(db, sql`
    INSERT INTO subjects(unit, class, name, teacher, evaluation_mode)
    VALUES (${unit}, ${input.schoolClass}, ${input.name.trim()}, ${input.teacher ?? null}, ${mode}) RETURNING id
  `);
  return (await subjects(db, unit, input.schoolClass)).find((entry) => entry.id === Number(id))!;
}

async function updateYearImpl(db: Database, unit: number, id: number, input: YearInput): Promise<AcademicYear> {
  await requireYear(db, unit, id);
  await ensureUniqueYearName(db, unit, input.name, id);
  await db.execute(sql`
    UPDATE years SET name = ${input.name.trim()}, min_grade = ${input.minGrade},
      min_attendance = ${input.minAttendance} WHERE id = ${id} AND unit = ${unit}
  `);
  return requireYear(db, unit, id);
}

async function updateClassImpl(db: Database, unit: number, id: number, input: ClassInput): Promise<SchoolClass> {
  const current = await requireClass(db, unit, id);
  await requireYear(db, unit, input.year);
  const { groupName } = classParts(input.name, '');
  const section = clean(input.section) || current.section;
  const displayName = section ? `${groupName} ${section}` : groupName;
  await ensureUniqueClassName(db, unit, input.year, displayName, id);
  if (input.capacity < current.occupied) throw new BusinessError('Capacidade inferior ao número de inscrições ativas. Aumente a capacidade ou cancele inscrições antes de salvar.');
  if (input.year !== current.year && (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM enrollments WHERE class = ${id})`))) {
    throw new BusinessError('Uma turma com inscrições não pode mudar de período. Cancele as inscrições ou crie outra turma.');
  }
  const mode = normalizeModes(input.evaluationModes, input.evaluationMode || current.evaluationMode).join(', ');
  const requested = (input.variations ?? []).map((value) => clean(value)).filter(Boolean);
  if (requested.length === 0) {
    await db.execute(sql`
      UPDATE classes SET year = ${input.year}, name = ${displayName}, group_name = ${groupName}, section = ${section},
        course = ${clean(input.course) || current.course}, stage = ${clean(input.stage) || current.stage},
        grade = ${clean(input.grade) || current.grade}, shift = ${input.shift.trim()}, capacity = ${input.capacity},
        evaluation_mode = ${mode}
      WHERE id = ${id} AND unit = ${unit}
    `);
    return requireClass(db, unit, id);
  }

  if (input.year !== current.year) {
    throw new BusinessError('Não é possível alterar as variações ao mudar o ano letivo. Crie uma nova turma no ano desejado.');
  }
  const sections = [...new Map(requested.map((value) => [value.toLocaleLowerCase('pt-BR'), value])).values()];
  const currentKey = section.toLocaleLowerCase('pt-BR');
  if (!sections.some((value) => value.toLocaleLowerCase('pt-BR') === currentKey)) {
    throw new BusinessError('A classe atual deve permanecer entre as variações.');
  }
  const all = await classes(db, unit);
  const siblings = all.filter(
    (entry) => entry.year === current.year && entry.groupName.toLocaleLowerCase('pt-BR') === current.groupName.toLocaleLowerCase('pt-BR'),
  );
  const siblingBySection = new Map(siblings.filter((entry) => entry.id !== id).map((entry) => [entry.section.toLocaleLowerCase('pt-BR'), entry]));
  const desiredKeys = new Set(sections.map((value) => value.toLocaleLowerCase('pt-BR')));

  await db.execute(sql`
    UPDATE classes SET year = ${input.year}, name = ${displayName}, group_name = ${groupName}, section = ${section},
      course = ${clean(input.course) || current.course}, stage = ${clean(input.stage) || current.stage},
      grade = ${clean(input.grade) || current.grade}, shift = ${input.shift.trim()}, capacity = ${input.capacity},
      evaluation_mode = ${mode}
    WHERE id = ${id} AND unit = ${unit}
  `);
  for (const value of sections) {
    const key = value.toLocaleLowerCase('pt-BR');
    if (key === currentKey) continue;
    const name = `${groupName} ${value}`;
    const existing = siblingBySection.get(key);
    if (existing) {
      await ensureUniqueClassName(db, unit, input.year, name, existing.id);
      await db.execute(sql`
        UPDATE classes SET name = ${name}, group_name = ${groupName}, section = ${value}
        WHERE id = ${existing.id} AND unit = ${unit}
      `);
    } else {
      await ensureUniqueClassName(db, unit, input.year, name, null);
      await db.execute(sql`
        INSERT INTO classes(unit, year, name, group_name, section, course, stage, grade, shift, capacity, evaluation_mode)
        VALUES (${unit}, ${input.year}, ${name}, ${groupName}, ${value}, ${clean(input.course)}, ${clean(input.stage)},
          ${clean(input.grade)}, ${input.shift.trim()}, ${input.capacity}, ${mode})
      `);
    }
  }
  for (const sibling of siblings) {
    const key = sibling.section.toLocaleLowerCase('pt-BR');
    if (sibling.id === id || desiredKeys.has(key)) continue;
    await removeEmptyClassVariation(db, unit, sibling);
  }
  return requireClass(db, unit, id);
}

async function removeEmptyClassVariation(db: Database, unit: number, schoolClass: SchoolClass): Promise<void> {
  const dependencies = await row<Record<string, unknown>>(db, sql`
    SELECT
      (SELECT count(*) FROM enrollments WHERE class = ${schoolClass.id}) enrollments,
      (SELECT count(*) FROM subjects WHERE class = ${schoolClass.id} AND unit = ${unit}) subjects,
      (SELECT count(*) FROM meetings WHERE class = ${schoolClass.id} AND unit = ${unit}) meetings,
      (SELECT count(*) FROM class_schedules WHERE class = ${schoolClass.id} AND unit = ${unit}) schedules,
      (SELECT count(*) FROM lesson_plans WHERE class = ${schoolClass.id} AND unit = ${unit}) plans,
      (SELECT count(*) FROM lesson_records WHERE class = ${schoolClass.id} AND unit = ${unit}) records,
      (SELECT count(*) FROM homework_assignments WHERE class = ${schoolClass.id} AND unit = ${unit}) homework,
      (SELECT count(*) FROM scheduled_lessons WHERE class = ${schoolClass.id} AND unit = ${unit}) scheduled
  `);
  if (Object.values(dependencies ?? {}).some((value) => Number(value) > 0)) {
    throw new BusinessError(`A classe ${schoolClass.section || schoolClass.name} possui vínculos e não pode ser removida das variações. Remova os vínculos ou mantenha a classe.`);
  }
  await db.execute(sql`UPDATE enrollment_applications SET desired_class = NULL WHERE desired_class = ${schoolClass.id}`);
  await db.execute(sql`UPDATE reenrollment_invitations SET destination_class = NULL WHERE destination_class = ${schoolClass.id}`);
  await db.execute(sql`DELETE FROM classes WHERE id = ${schoolClass.id} AND unit = ${unit}`);
}

async function updateSubjectImpl(db: Database, unit: number, id: number, input: SubjectInput): Promise<Subject> {
  const current = (await subjects(db, unit, null)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Matéria não encontrada.');
  await requireClass(db, unit, input.schoolClass);
  await validateTeacher(db, unit, input.teacher ?? null);
  if (current.schoolClass !== input.schoolClass && (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM diary_days WHERE subject = ${id})`))) {
    throw new BusinessError('Uma matéria com lançamentos não pode mudar de turma. Crie outra matéria na turma desejada.');
  }
  const mode = normalizeModes(input.evaluationModes, input.evaluationMode || current.evaluationMode).join(', ');
  await db.execute(sql`
    UPDATE subjects SET name = ${input.name.trim()}, class = ${input.schoolClass}, teacher = ${input.teacher ?? null},
      evaluation_mode = ${mode} WHERE id = ${id} AND unit = ${unit}
  `);
  return (await subjects(db, unit, null)).find((entry) => entry.id === id)!;
}

async function deleteSubjectImpl(db: Database, unit: number, id: number): Promise<void> {
  const current = (await subjects(db, unit, null)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Matéria não encontrada.');
  await db.execute(sql`DELETE FROM subjects WHERE id = ${id} AND unit = ${unit}`);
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
  await db.execute(sql`DELETE FROM subjects WHERE class = ${id} AND unit = ${unit}`);
  await db.execute(sql`DELETE FROM classes WHERE id = ${id} AND unit = ${unit}`);
}

async function deleteYearImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireYear(db, unit, id);
  const classCount = Number(await scalar<number>(db, sql`SELECT count(*) FROM classes WHERE year = ${id} AND unit = ${unit}`));
  if (classCount > 0) throw new BusinessError('Não é possível excluir um ano letivo com turmas cadastradas. Exclua as turmas primeiro.');
  const enrollments = Number(await scalar<number>(db, sql`SELECT count(*) FROM enrollments WHERE year = ${id} AND unit = ${unit}`));
  if (enrollments > 0) throw new BusinessError('Não é possível excluir um ano letivo com matrículas registradas. Exclua ou transfira as matrículas antes.');
  const applications = Number(await scalar<number>(db, sql`SELECT count(*) FROM enrollment_applications WHERE year = ${id} AND unit = ${unit}`));
  if (applications > 0) throw new BusinessError('Não é possível excluir um ano letivo com inscrições registradas. Exclua ou arquive as inscrições antes.');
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
  if (found) throw new BusinessError('Já existe uma turma com esse nome neste ano letivo. Escolha outro nome.');
}

async function ensureUniqueYearName(db: Database, unit: number, name: string, excludeId: number | null): Promise<void> {
  const exclude = excludeId == null ? sql`` : sql` AND id <> ${excludeId}`;
  const found = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM years WHERE unit = ${unit} AND lower(name) = lower(${name.trim()})${exclude})
  `);
  if (found) throw new BusinessError('Já existe um ano letivo com esse nome nesta unidade. Escolha outro nome.');
}

function splitModes(value: string | null | undefined): string[] {
  return [...new Set(String(value ?? '').split(',').map((entry) => entry.trim()).filter(Boolean))];
}

function normalizeModes(values: string[] | undefined, legacy?: string | null): string[] {
  const selected = (values ?? []).map((value) => clean(value)).filter(Boolean);
  if (selected.length > 0) {
    const unique = [...new Set(selected)];
    if (unique.length < 2) throw new BusinessError('Selecione pelo menos duas formas de acompanhamento.');
    return unique;
  }
  const inherited = splitModes(legacy);
  return inherited.length === 0 ? ['Não definido'] : inherited;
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
export const deleteSubject = withTransaction(deleteSubjectImpl);
export const deleteClass = withTransaction(deleteClassImpl);
export const deleteYear = withTransaction(deleteYearImpl);

export interface AcademicCalendar {
  id: number;
  unit: number;
  year: number;
  name: string;
  startsOn: string | null;
  endsOn: string | null;
  events: { date: string; title: string; type?: string }[];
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

export async function saveCalendar(
  db: Database,
  unit: number,
  input: {
    year: number;
    name: string;
    startsOn?: string | null;
    endsOn?: string | null;
    events?: { date: string; title: string; type?: string }[];
    active?: boolean;
  },
): Promise<AcademicCalendar> {
  await requireYear(db, unit, input.year);
  if (!input.name || input.name.trim() === '') throw new BusinessError('Informe o nome do calendário.');
  const events = normalizeCalendarEvents(input.events);
  await db.execute(sql`
    INSERT INTO academic_calendars(unit, year, name, starts_on, ends_on, events, active)
    VALUES (${unit}, ${input.year}, ${input.name.trim()}, ${input.startsOn ?? null}, ${input.endsOn ?? null},
      ${JSON.stringify(events)}::jsonb, ${input.active !== false})
    ON CONFLICT (year, name) DO UPDATE SET starts_on = excluded.starts_on, ends_on = excluded.ends_on,
      events = excluded.events, active = excluded.active, updated_at = now()
  `);
  return (await calendars(db, unit, input.year)).find((entry) => entry.name === input.name.trim())!;
}

function normalizeCalendarEvents(events: { date: string; title: string; type?: string }[] | undefined): { date: string; title: string; type: string }[] {
  return (events ?? []).map((event) => {
    const date = clean(event.date);
    const title = clean(event.title);
    const type = clean(event.type || 'EVENTO').toUpperCase();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !title || !type) {
      throw new BusinessError('Preencha data, nome e tipo de todos os eventos.');
    }
    return { date, title, type };
  });
}

export async function updateCalendar(
  db: Database,
  unit: number,
  id: number,
  input: {
    year: number;
    name: string;
    startsOn?: string | null;
    endsOn?: string | null;
    events?: { date: string; title: string; type?: string }[];
    active?: boolean;
  },
): Promise<AcademicCalendar> {
  await requireYear(db, unit, input.year);
  if (!input.name || input.name.trim() === '') throw new BusinessError('Informe o nome do calendário.');
  const events = normalizeCalendarEvents(input.events);
  const changed = await scalar<number>(db, sql`
    UPDATE academic_calendars SET year = ${input.year}, name = ${input.name.trim()}, starts_on = ${input.startsOn ?? null},
      ends_on = ${input.endsOn ?? null}, events = ${JSON.stringify(events)}::jsonb, active = ${input.active !== false},
      updated_at = now()
    WHERE unit = ${unit} AND id = ${id} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Calendário não encontrado.');
  return (await calendars(db, unit, input.year)).find((entry) => entry.id === id)!;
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
    FROM class_schedules cs JOIN classes c ON c.id = cs.class AND c.unit = cs.unit
    JOIN subjects s ON s.id = cs.subject AND s.unit = cs.unit
    LEFT JOIN people p ON p.id = s.teacher AND p.unit = s.unit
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

export async function saveSchedule(
  db: Database,
  unit: number,
  input: { classId: number; subjectId: number; weekday: number; startsAt: string; endsAt: string; room?: string; active?: boolean },
): Promise<ClassSchedule> {
  const schoolClass = await requireClass(db, unit, input.classId);
  const subject = (await subjects(db, unit, input.classId)).find((entry) => entry.id === input.subjectId);
  if (!subject) throw new BusinessError('Matéria não pertence à turma selecionada. Selecione uma matéria da turma.');
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7) throw new BusinessError('Dia da semana inválido. Escolha um dia entre 1 (segunda) e 7 (domingo).');
  const startsAt = clean(input.startsAt);
  const endsAt = clean(input.endsAt);
  if (!/^\d{2}:\d{2}$/.test(startsAt) || !/^\d{2}:\d{2}$/.test(endsAt)) throw new BusinessError('Horário inválido. Informe horas no formato HH:MM.');
  if (endsAt <= startsAt) throw new BusinessError('O fim do horário deve ser posterior ao início. Ajuste os horários.');
  await db.execute(sql`
    INSERT INTO class_schedules(unit, class, subject, weekday, starts_at, ends_at, room, active)
    VALUES (${unit}, ${schoolClass.id}, ${subject.id}, ${input.weekday}, ${startsAt}::time, ${endsAt}::time,
      ${clean(input.room)}, ${input.active !== false})
    ON CONFLICT (class, subject, weekday, starts_at) DO UPDATE SET ends_at = excluded.ends_at,
      room = excluded.room, active = excluded.active
  `);
  return (await schedules(db, unit, schoolClass.id)).find((entry) =>
    entry.subjectId === subject.id && entry.weekday === input.weekday && entry.startsAt === startsAt,
  )!;
}

export async function updateSchedule(
  db: Database,
  unit: number,
  id: number,
  input: { classId: number; subjectId: number; weekday: number; startsAt: string; endsAt: string; room?: string; active?: boolean },
): Promise<ClassSchedule> {
  const schoolClass = await requireClass(db, unit, input.classId);
  const subject = (await subjects(db, unit, input.classId)).find((entry) => entry.id === input.subjectId);
  if (!subject) throw new BusinessError('Matéria não pertence à turma selecionada. Selecione uma matéria da turma.');
  if (!Number.isInteger(input.weekday) || input.weekday < 1 || input.weekday > 7) throw new BusinessError('Dia da semana inválido. Escolha um dia entre 1 (segunda) e 7 (domingo).');
  const startsAt = clean(input.startsAt);
  const endsAt = clean(input.endsAt);
  if (!/^\d{2}:\d{2}$/.test(startsAt) || !/^\d{2}:\d{2}$/.test(endsAt)) throw new BusinessError('Horário inválido. Informe horas no formato HH:MM.');
  if (endsAt <= startsAt) throw new BusinessError('O fim do horário deve ser posterior ao início. Ajuste os horários.');
  const changed = await scalar<number>(db, sql`
    UPDATE class_schedules SET class = ${schoolClass.id}, subject = ${subject.id}, weekday = ${input.weekday},
      starts_at = ${startsAt}::time, ends_at = ${endsAt}::time, room = ${clean(input.room)}, active = ${input.active !== false}
    WHERE id = ${id} AND unit = ${unit} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Horário não encontrado.');
  return (await schedules(db, unit, schoolClass.id)).find((entry) => entry.id === id)!;
}

export async function removeSchedule(db: Database, unit: number, id: number): Promise<void> {
  const changed = await scalar<number>(db, sql`DELETE FROM class_schedules WHERE id = ${id} AND unit = ${unit} RETURNING id`);
  if (changed == null) throw new NotFoundError('Horário não encontrado.');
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
    LEFT JOIN people p ON p.id = sl.teacher AND p.unit = sl.unit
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
    FROM class_schedules cs JOIN subjects s ON s.id = cs.subject AND s.unit = cs.unit
    WHERE cs.unit = ${unit} AND cs.class = ${classId} AND cs.active
  `);
  const start = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start > end) throw new BusinessError('Intervalo de datas inválido. Informe a data final igual ou posterior à inicial.');
  for (const schedule of rows) {
    const weekday = Number(schedule.weekday);
    for (const day = new Date(start); day <= end; day.setUTCDate(day.getUTCDate() + 1)) {
      const isoWeekday = day.getUTCDay() === 0 ? 7 : day.getUTCDay();
      if (isoWeekday !== weekday) continue;
      const lessonDate = day.toISOString().slice(0, 10);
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
