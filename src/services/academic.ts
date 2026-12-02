import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean } from '../lib/values';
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
