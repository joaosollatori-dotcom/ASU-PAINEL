import { query, row, scalar, sql, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly } from '../lib/values';
import { requireClass, subjects } from './academic';

export interface Meeting {
  id: number;
  date: string | null;
  topic: string;
  subject: number | null;
  subjectName: string;
}

export interface Attendance {
  enrollment: number;
  studentName: string;
  status: string;
  notes: string;
}

export async function list(db: Database, unit: number, schoolClass: number): Promise<Meeting[]> {
  await requireClass(db, unit, schoolClass);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT m.id, m.held_on date, m.topic, m.subject, coalesce(s.name, '') "subjectName"
    FROM meetings m LEFT JOIN subjects s ON s.id = m.subject AND s.unit = m.unit
    WHERE m.unit = ${unit} AND m.class = ${schoolClass} ORDER BY m.held_on DESC, m.id DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    date: dateOnly(entry.date),
    topic: String(entry.topic ?? ''),
    subject: entry.subject == null ? null : Number(entry.subject),
    subjectName: String(entry.subjectName ?? ''),
  }));
}

export async function create(db: Database, unit: number, schoolClass: number, date: string, topic: string, subject: number | null): Promise<Meeting> {
  await requireClass(db, unit, schoolClass);
  await validateSubject(db, unit, schoolClass, subject);
  const id = await scalar<number>(db, sql`
    INSERT INTO meetings(unit, class, held_on, topic, subject)
    VALUES (${unit}, ${schoolClass}, ${date}, ${topic.trim()}, ${subject}) RETURNING id
  `);
  await db.execute(sql`
    INSERT INTO meeting_attendance(meeting, enrollment)
    SELECT ${Number(id)}, id FROM enrollments WHERE unit = ${unit} AND class = ${schoolClass} AND status = 'Ativa'
  `);
  return (await list(db, unit, schoolClass)).find((entry) => entry.id === Number(id))!;
}

export async function update(db: Database, unit: number, schoolClass: number, meeting: number, date: string, topic: string, subject: number | null): Promise<Meeting> {
  await requireClass(db, unit, schoolClass);
  if (!(await list(db, unit, schoolClass)).some((entry) => entry.id === meeting)) throw new NotFoundError('Encontro não encontrado nesta turma.');
  await validateSubject(db, unit, schoolClass, subject);
  await db.execute(sql`
    UPDATE meetings SET held_on = ${date}, topic = ${topic.trim()}, subject = ${subject}
    WHERE id = ${meeting} AND unit = ${unit} AND class = ${schoolClass}
  `);
  return (await list(db, unit, schoolClass)).find((entry) => entry.id === meeting)!;
}

export async function attendance(db: Database, unit: number, schoolClass: number, meeting: number): Promise<Attendance[]> {
  if (!(await list(db, unit, schoolClass)).some((entry) => entry.id === meeting)) throw new NotFoundError('Encontro não encontrado nesta turma.');
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT a.enrollment, p.name "studentName", a.status, a.notes
    FROM meeting_attendance a JOIN enrollments e ON e.id = a.enrollment AND e.unit = ${unit}
    JOIN people p ON p.id = e.student AND p.unit = e.unit
    WHERE a.meeting = ${meeting} ORDER BY p.name
  `);
  return rows.map((entry) => ({
    enrollment: Number(entry.enrollment),
    studentName: String(entry.studentName ?? ''),
    status: String(entry.status ?? ''),
    notes: String(entry.notes ?? ''),
  }));
}

export async function saveAttendance(
  db: Database,
  unit: number,
  schoolClass: number,
  meeting: number,
  entries: { enrollment: number; status: string; notes?: string | null }[],
): Promise<Attendance[]> {
  const roster = await attendance(db, unit, schoolClass, meeting);
  for (const entry of entries) {
    if (!roster.some((item) => item.enrollment === entry.enrollment)) throw new BusinessError('Participante fora da lista deste encontro. Atualize a página e use a lista atual.');
    if (!['Não registrada', 'Presente', 'Ausente', 'Ausência justificada'].includes(entry.status)) throw new BusinessError('Presença inválida. Escolha Não registrada, Presente, Ausente ou Ausência justificada.');
    const notes = entry.notes == null ? '' : entry.notes.trim();
    if (entry.status === 'Ausência justificada' && notes === '') throw new BusinessError('Informe a justificativa da ausência.');
    await db.execute(sql`
      INSERT INTO meeting_attendance_history(meeting, enrollment, previous_status, previous_notes)
      SELECT meeting, enrollment, status, notes FROM meeting_attendance
      WHERE meeting = ${meeting} AND enrollment = ${entry.enrollment} AND (status <> ${entry.status} OR notes <> ${notes})
    `);
    await db.execute(sql`
      UPDATE meeting_attendance SET status = ${entry.status}, notes = ${notes}, updated_at = now()
      WHERE meeting = ${meeting} AND enrollment = ${entry.enrollment}
    `);
  }
  return attendance(db, unit, schoolClass, meeting);
}

async function validateSubject(db: Database, unit: number, schoolClass: number, subject: number | null): Promise<void> {
  if (subject == null) return;
  if (!(await subjects(db, unit, schoolClass)).some((entry) => entry.id === subject)) {
    throw new BusinessError('Matéria não pertence à turma selecionada. Selecione uma matéria da turma.');
  }
}
