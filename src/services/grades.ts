import { query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError } from '../lib/errors';
import { requireClass, requireYear, subjects } from './academic';

export interface DiaryStudent {
  enrollment: number;
  studentName: string;
  grade: number | null;
  attendance: 'P' | 'F' | null;
  notes: string;
}

export interface DiaryDay {
  date: string;
  subject: number;
  subjectName: string;
  hadClass: boolean;
  students: DiaryStudent[];
}

export interface DiaryEntryInput {
  enrollment: number;
  grade: number | null;
  attendance: 'P' | 'F' | null;
  notes?: string;
}

function validDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(`${value}T12:00:00`))) {
    throw new BusinessError('Informe uma data válida.');
  }
  return value;
}

export async function diary(
  db: Database,
  unit: number,
  classId: number,
  subjectId: number,
  date: string,
): Promise<DiaryDay> {
  await requireClass(db, unit, classId);
  const selected = (await subjects(db, unit, classId)).find((entry) => entry.id === subjectId);
  if (!selected) throw new BusinessError('Disciplina não pertence à turma selecionada. Selecione uma matéria da turma.');
  if (!selected.evaluationModes.includes('Notas')) throw new BusinessError('Esta matéria não utiliza notas. Use o acompanhamento por frequência no diário.');
  const lessonDate = validDate(date);
  const day = await row<Record<string, unknown>>(db, sql`
    SELECT id, had_class "hadClass"
    FROM diary_days
    WHERE unit = ${unit} AND class = ${classId} AND subject = ${subjectId} AND lesson_date = ${lessonDate}::date
  `);
  const dayId = day?.id == null ? 0 : Number(day.id);
  const students = await query<Record<string, unknown>>(db, sql`
    SELECT e.id enrollment, p.name "studentName", de.grade, de.attendance, de.notes
    FROM enrollments e JOIN people p ON p.id = e.student AND p.unit = e.unit
    LEFT JOIN diary_entries de ON de.day = ${dayId} AND de.enrollment = e.id
    WHERE e.unit = ${unit} AND e.class = ${classId} AND e.status = 'Ativa'
    ORDER BY p.name
  `);
  return {
    date: lessonDate,
    subject: subjectId,
    subjectName: selected.name,
    hadClass: Boolean(day?.hadClass),
    students: students.map((entry) => ({
      enrollment: Number(entry.enrollment),
      studentName: String(entry.studentName ?? ''),
      grade: entry.grade == null ? null : Number(entry.grade),
      attendance: entry.attendance === 'P' || entry.attendance === 'F' ? entry.attendance : null,
      notes: String(entry.notes ?? ''),
    })),
  };
}

async function saveDiaryImpl(
  db: Database,
  unit: number,
  classId: number,
  subjectId: number,
  date: string,
  hadClass: boolean,
  entries: DiaryEntryInput[],
): Promise<DiaryDay> {
  const current = await diary(db, unit, classId, subjectId, date);
  if (current.students.length === 0) throw new BusinessError('A turma não possui inscrições ativas. Matricule ao menos um participante antes de lançar notas.');
  const allowed = new Set(current.students.map((entry) => entry.enrollment));
  const byEnrollment = new Map<number, DiaryEntryInput>();
  for (const entry of entries) {
    if (!allowed.has(entry.enrollment)) throw new BusinessError('Matrícula não pertence à turma. Atualize a página e selecione uma matrícula da turma.');
    if (byEnrollment.has(entry.enrollment)) throw new BusinessError('Matrícula repetida no diário. Remova a duplicidade e salve novamente.');
    byEnrollment.set(entry.enrollment, entry);
  }
  if (hadClass) {
    for (const student of current.students) {
      const entry = byEnrollment.get(student.enrollment);
      if (!entry) throw new BusinessError('Preencha todos os alunos quando houver aula.');
      if (entry.attendance !== 'P' && entry.attendance !== 'F') throw new BusinessError('Marque P ou F para todos os alunos.');
      if (entry.attendance === 'P' && (entry.grade == null || !Number.isFinite(Number(entry.grade)) || Number(entry.grade) < 0 || Number(entry.grade) > 10)) {
        throw new BusinessError('Informe uma nota entre 0 e 10 para os alunos presentes.');
      }
      if (entry.attendance === 'F' && entry.grade != null && (!Number.isFinite(Number(entry.grade)) || Number(entry.grade) < 0 || Number(entry.grade) > 10)) {
        throw new BusinessError('A nota deve estar entre 0 e 10. Informe um valor nesse intervalo.');
      }
    }
  }
  const dayId = Number(await scalar<number>(db, sql`
    INSERT INTO diary_days(unit, class, subject, lesson_date, had_class)
    VALUES (${unit}, ${classId}, ${subjectId}, ${date}::date, ${hadClass})
    ON CONFLICT (class, subject, lesson_date) DO UPDATE SET had_class = excluded.had_class, updated_at = now()
    RETURNING id
  `));
  await db.execute(sql`DELETE FROM diary_entries WHERE day = ${dayId}`);
  if (hadClass) {
    for (const student of current.students) {
      const entry = byEnrollment.get(student.enrollment)!;
      await db.execute(sql`
        INSERT INTO diary_entries(unit, day, enrollment, grade, attendance, notes)
        VALUES (${unit}, ${dayId}, ${student.enrollment}, ${entry.grade == null ? null : Number(entry.grade)}, ${entry.attendance}, ${String(entry.notes ?? '').trim()})
      `);
    }
  }
  return diary(db, unit, classId, subjectId, current.date);
}

async function saveDiaryEntryImpl(
  db: Database,
  unit: number,
  classId: number,
  subjectId: number,
  date: string,
  enrollment: number,
  input: DiaryEntryInput,
): Promise<DiaryDay> {
  const current = await diary(db, unit, classId, subjectId, date);
  if (!current.students.some((student) => student.enrollment === enrollment)) {
    throw new BusinessError('Matrícula não pertence à turma. Atualize a página e selecione uma matrícula da turma.');
  }
  if (input.attendance !== 'P' && input.attendance !== 'F') throw new BusinessError('Marque P ou F para o aluno.');
  if (input.attendance === 'P' && (input.grade == null || !Number.isFinite(Number(input.grade)) || Number(input.grade) < 0 || Number(input.grade) > 10)) {
    throw new BusinessError('Informe uma nota entre 0 e 10 para o aluno presente.');
  }
  if (input.attendance === 'F' && input.grade != null && (!Number.isFinite(Number(input.grade)) || Number(input.grade) < 0 || Number(input.grade) > 10)) {
    throw new BusinessError('A nota deve estar entre 0 e 10. Informe um valor nesse intervalo.');
  }
  const dayId = Number(await scalar<number>(db, sql`
    INSERT INTO diary_days(unit, class, subject, lesson_date, had_class)
    VALUES (${unit}, ${classId}, ${subjectId}, ${date}::date, true)
    ON CONFLICT (class, subject, lesson_date) DO UPDATE SET had_class = true, updated_at = now()
    RETURNING id
  `));
  await db.execute(sql`
    INSERT INTO diary_entries(unit, day, enrollment, grade, attendance, notes)
    VALUES (${unit}, ${dayId}, ${enrollment}, ${input.grade == null ? null : Number(input.grade)}, ${input.attendance}, ${String(input.notes ?? '').trim()})
    ON CONFLICT (day, enrollment) DO UPDATE SET grade = excluded.grade, attendance = excluded.attendance, notes = excluded.notes
  `);
  return diary(db, unit, classId, subjectId, date);
}

async function removeDiaryEntryImpl(
  db: Database,
  unit: number,
  classId: number,
  subjectId: number,
  date: string,
  enrollment: number,
): Promise<DiaryDay> {
  const current = await diary(db, unit, classId, subjectId, date);
  if (!current.students.some((student) => student.enrollment === enrollment)) {
    throw new BusinessError('Matrícula não pertence à turma. Atualize a página e selecione uma matrícula da turma.');
  }
  await db.execute(sql`
    DELETE FROM diary_entries
    WHERE day IN (
      SELECT id FROM diary_days WHERE unit = ${unit} AND class = ${classId} AND subject = ${subjectId} AND lesson_date = ${date}::date
    ) AND enrollment = ${enrollment}
  `);
  return diary(db, unit, classId, subjectId, date);
}

export const saveDiaryEntry = withTransaction(saveDiaryEntryImpl);
export const removeDiaryEntry = withTransaction(removeDiaryEntryImpl);

export const saveDiary = withTransaction(saveDiaryImpl);

export async function results(db: Database, unit: number, classId: number): Promise<Record<string, unknown>[]> {
  const schoolClass = await requireClass(db, unit, classId);
  if (!schoolClass.evaluationModes.includes('Notas') && !(await subjects(db, unit, classId)).some((entry) => entry.evaluationModes.includes('Notas'))) {
    return [];
  }
  const year = await requireYear(db, unit, schoolClass.year);
  return query<Record<string, unknown>>(db, sql`
    SELECT e.id enrollment, p.id student, p.name student_name, s.id subject, s.name subject_name,
           round(avg(de.grade)::numeric, 2) mean,
           round((100.0 * count(*) FILTER (WHERE de.attendance = 'P') / nullif(count(de.id), 0))::numeric, 2) attendance,
           count(DISTINCT dd.lesson_date) registered_days,
           CASE WHEN count(de.id) = 0 THEN 'Sem lançamento'
                WHEN avg(de.grade) >= ${year.minGrade}
                  AND 100.0 * count(*) FILTER (WHERE de.attendance = 'P') / nullif(count(de.id), 0) >= ${year.minAttendance}
                  THEN 'Aprovado' ELSE 'Em recuperação' END status
    FROM enrollments e JOIN people p ON p.id = e.student AND p.unit = e.unit
    JOIN subjects s ON s.class = e.class AND s.unit = e.unit
    LEFT JOIN diary_days dd ON dd.class = e.class AND dd.subject = s.id AND dd.unit = e.unit AND dd.had_class
    LEFT JOIN diary_entries de ON de.day = dd.id AND de.enrollment = e.id
    WHERE e.unit = ${unit} AND e.class = ${classId} AND e.status = 'Ativa' AND s.evaluation_mode LIKE '%Notas%'
    GROUP BY e.id, p.id, p.name, s.id, s.name ORDER BY p.name, s.name
  `);
}

export async function descriptiveResults(
  db: Database,
  unit: number,
  classId: number,
  subjectId: number,
  month: string,
): Promise<Record<string, unknown>[]> {
  const schoolClass = await requireClass(db, unit, classId);
  const selected = (await subjects(db, unit, classId)).find((entry) => entry.id === subjectId);
  if (!selected) throw new BusinessError('Disciplina não pertence à turma selecionada.');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new BusinessError('Informe um mês válido para o relatório.');
  const from = `${month}-01`;
  return query<Record<string, unknown>>(db, sql`
    SELECT e.id enrollment, p.id student, p.name student_name,
           count(DISTINCT dd.id) FILTER (WHERE dd.had_class) registered_days,
           count(de.id) FILTER (WHERE dd.had_class AND de.attendance = 'P') presences,
           count(de.id) FILTER (WHERE dd.had_class AND de.attendance = 'F') absences,
           round((100.0 * count(de.id) FILTER (WHERE dd.had_class AND de.attendance = 'P')
             / nullif(count(de.id) FILTER (WHERE dd.had_class), 0))::numeric, 2) attendance,
           coalesce(string_agg(nullif(btrim(de.notes), ''), ' · ' ORDER BY dd.lesson_date)
             FILTER (WHERE nullif(btrim(de.notes), '') IS NOT NULL), '') descriptive_feedback,
           CASE WHEN count(de.id) FILTER (WHERE dd.had_class AND nullif(btrim(de.notes), '') IS NOT NULL) > 0
             THEN 'Concluído' ELSE 'Pendente' END feedback_status
    FROM enrollments e
    JOIN people p ON p.id = e.student AND p.unit = e.unit
    LEFT JOIN diary_days dd ON dd.unit = e.unit AND dd.class = e.class AND dd.subject = ${subjectId}
      AND dd.lesson_date >= ${from}::date AND dd.lesson_date < (${from}::date + interval '1 month')
    LEFT JOIN diary_entries de ON de.day = dd.id AND de.enrollment = e.id
    WHERE e.unit = ${unit} AND e.class = ${schoolClass.id} AND e.status = 'Ativa'
    GROUP BY e.id, p.id, p.name
    ORDER BY p.name
  `);
}
