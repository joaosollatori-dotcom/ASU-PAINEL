import { exists, query, row, scalar, sql, type Database } from '../db/client';
import { BusinessError } from '../lib/errors';
import { requireClass, requireYear, subjects } from './academic';

export interface Mark {
  enrollment: number;
  studentName: string;
  subject: number;
  subjectName: string;
  period: number;
  grade: number | null;
  lessons: number | null;
  absences: number | null;
  closed: boolean;
}

export interface MarkInput {
  enrollment: number;
  grade: number;
  lessons: number;
  absences: number;
}

export async function diary(db: Database, unit: number, classId: number, subjectId: number, period: number): Promise<Mark[]> {
  const schoolClass = await requireClass(db, unit, classId);
  const year = await requireYear(db, unit, schoolClass.year);
  const selected = (await subjects(db, unit, classId)).find((entry) => entry.id === subjectId);
  if (!selected) throw new BusinessError('Disciplina não pertence à turma selecionada.');
  if (!selected.evaluationModes.includes('Notas')) throw new BusinessError('Esta matéria não utiliza notas. Use Encontros e presença.');
  if (period < 1 || period > year.periods) throw new BusinessError('Etapa fora do período configurado.');
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT e.id enrollment, p.name "studentName", ${subjectId}::int subject, s.name "subjectName",
           ${period}::int period, m.grade, m.lessons, m.absences,
           EXISTS(SELECT 1 FROM closures z WHERE z.class = e.class AND z.period = ${period}) closed
    FROM enrollments e JOIN people p ON p.id = e.student AND p.unit = e.unit
    JOIN subjects s ON s.id = ${subjectId} AND s.unit = ${unit}
    LEFT JOIN marks m ON m.enrollment = e.id AND m.subject = ${subjectId} AND m.period = ${period}
    WHERE e.unit = ${unit} AND e.class = ${classId} AND e.status = 'Ativa' ORDER BY p.name
  `);
  return rows.map((entry) => ({
    enrollment: Number(entry.enrollment),
    studentName: String(entry.studentName ?? ''),
    subject: Number(entry.subject),
    subjectName: String(entry.subjectName ?? ''),
    period: Number(entry.period),
    grade: entry.grade == null ? null : Number(entry.grade),
    lessons: entry.lessons == null ? null : Number(entry.lessons),
    absences: entry.absences == null ? null : Number(entry.absences),
    closed: Boolean(entry.closed),
  }));
}

export async function saveDiary(
  db: Database,
  unit: number,
  classId: number,
  subjectId: number,
  period: number,
  marks: MarkInput[],
): Promise<Mark[]> {
  const current = await diary(db, unit, classId, subjectId, period);
  if (current.length > 0 && current[0].closed) throw new BusinessError('A etapa está encerrada e não aceita alterações.');
  const allowed = new Set(current.map((entry) => entry.enrollment));
  for (const mark of marks) {
    if (!allowed.has(mark.enrollment)) throw new BusinessError('Matrícula não pertence à turma.');
    if (mark.absences > mark.lessons) throw new BusinessError('Faltas não podem superar a quantidade de aulas.');
    await db.execute(sql`
      INSERT INTO marks(enrollment, subject, period, grade, lessons, absences)
      VALUES (${mark.enrollment}, ${subjectId}, ${period}, ${mark.grade}, ${mark.lessons}, ${mark.absences})
      ON CONFLICT (enrollment, subject, period) DO UPDATE SET grade = excluded.grade, lessons = excluded.lessons, absences = excluded.absences
    `);
  }
  return diary(db, unit, classId, subjectId, period);
}

export async function closePeriod(db: Database, unit: number, classId: number, period: number): Promise<void> {
  const schoolClass = await requireClass(db, unit, classId);
  const year = await requireYear(db, unit, schoolClass.year);
  if (period < 1 || period > year.periods) throw new BusinessError('Etapa avaliativa inválida.');
  const expected = Number(await scalar<number>(db, sql`
    SELECT count(*) FROM enrollments e CROSS JOIN subjects s
    WHERE e.unit = ${unit} AND e.class = ${classId} AND e.status = 'Ativa' AND s.unit = ${unit} AND s.class = ${classId} AND s.evaluation_mode LIKE '%Notas%'
  `));
  const registered = Number(await scalar<number>(db, sql`
    SELECT count(*) FROM marks m JOIN enrollments e ON e.id = m.enrollment AND e.unit = ${unit}
    JOIN subjects s ON s.id = m.subject AND s.unit = ${unit}
    WHERE e.class = ${classId} AND s.class = ${classId} AND s.evaluation_mode LIKE '%Notas%' AND m.period = ${period} AND e.status = 'Ativa'
  `));
  if (expected === 0 || registered !== expected) {
    throw new BusinessError(`Existem lançamentos pendentes. Esperados: ${expected}, registrados: ${registered}.`);
  }
  await db.execute(sql`INSERT INTO closures(class, period) VALUES (${classId}, ${period}) ON CONFLICT DO NOTHING`);
}

export async function results(db: Database, unit: number, classId: number): Promise<Record<string, unknown>[]> {
  const schoolClass = await requireClass(db, unit, classId);
  if (!schoolClass.evaluationModes.includes('Notas') && !(await subjects(db, unit, classId)).some((entry) => entry.evaluationModes.includes('Notas'))) {
    return [];
  }
  const year = await requireYear(db, unit, schoolClass.year);
  return query<Record<string, unknown>>(db, sql`
    SELECT e.id enrollment, p.id student, p.name student_name, s.id subject, s.name subject_name,
           round(avg(m.grade)::numeric, 2) mean,
           round((100.0 * (sum(m.lessons) - sum(m.absences)) / nullif(sum(m.lessons), 0))::numeric, 2) attendance,
           count(m.period) registered_periods,
           CASE WHEN count(m.period) = 0 THEN 'Sem lançamento'
                WHEN count(m.period) < ${year.periods}
                  OR (SELECT count(*) FROM closures z WHERE z.class = ${classId} AND z.period BETWEEN 1 AND ${year.periods}) < ${year.periods}
                  THEN 'Parcial'
                WHEN avg(m.grade) >= ${year.minGrade}
                  AND 100.0 * (sum(m.lessons) - sum(m.absences)) / nullif(sum(m.lessons), 0) >= ${year.minAttendance}
                  THEN 'Aprovado' ELSE 'Em recuperação' END status
    FROM enrollments e JOIN people p ON p.id = e.student AND p.unit = e.unit
    JOIN subjects s ON s.class = e.class AND s.unit = e.unit
    LEFT JOIN marks m ON m.enrollment = e.id AND m.subject = s.id AND m.period BETWEEN 1 AND ${year.periods}
    WHERE e.unit = ${unit} AND e.class = ${classId} AND e.status = 'Ativa' AND s.evaluation_mode LIKE '%Notas%'
    GROUP BY e.id, p.id, p.name, s.id, s.name ORDER BY p.name, s.name
  `);
}
