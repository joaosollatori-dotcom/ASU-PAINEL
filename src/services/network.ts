import { exists, query, row, scalar, sql, type Database } from '../db/client';
import { NotFoundError } from '../lib/errors';
import { clean } from '../lib/values';

export interface Unit {
  id: number;
  name: string;
  address: string;
  logo: string;
}

export async function units(db: Database): Promise<Unit[]> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, name, coalesce(address, '') address, coalesce(logo, '') logo FROM units ORDER BY id
  `);
  return rows.map(toUnit);
}

export async function unitsFor(db: Database, allowed: number[]): Promise<Unit[]> {
  return (await units(db)).filter((unit) => allowed.includes(unit.id));
}

export async function requireUnit(db: Database, id: number): Promise<Unit> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, name, coalesce(address, '') address, coalesce(logo, '') logo FROM units WHERE id = ${id}
  `);
  if (!found) throw new NotFoundError('Unidade escolar não encontrada.');
  return toUnit(found);
}

function toUnit(entry: Record<string, unknown>): Unit {
  return {
    id: Number(entry.id),
    name: String(entry.name ?? ''),
    address: String(entry.address ?? ''),
    logo: String(entry.logo ?? ''),
  };
}

export async function createUnit(db: Database, name: string, address: string, logo: string): Promise<Unit> {
  const id = await scalar<number>(db, sql`
    INSERT INTO units(name, address, logo) VALUES (${name.trim()}, ${clean(address)}, ${clean(logo)}) RETURNING id
  `);
  return requireUnit(db, Number(id));
}

export async function updateUnit(db: Database, id: number, name: string, address: string, logo: string): Promise<Unit> {
  await requireUnit(db, id);
  await db.execute(sql`
    UPDATE units SET name = ${name.trim()}, address = ${clean(address)}, logo = ${clean(logo)} WHERE id = ${id}
  `);
  return requireUnit(db, id);
}

export async function dashboard(db: Database, allowed: number[] | null): Promise<Record<string, unknown>> {
  let rows = await query<Record<string, unknown>>(db, sql`
    SELECT u.id, u.name,
      (SELECT count(*) FROM people p WHERE p.unit = u.id
         AND (p.category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = p.id AND pr.role = 'Aluno'))) students,
      (SELECT count(*) FROM classes c WHERE c.unit = u.id) classes,
      (SELECT count(*) FROM enrollments e WHERE e.unit = u.id AND e.status = 'Ativa') active_enrollments,
      (SELECT count(*) FROM subjects s WHERE s.unit = u.id AND s.teacher IS NULL) subjects_without_teacher
    FROM units u ORDER BY u.id
  `);
  if (allowed) rows = rows.filter((entry) => allowed.includes(Number(entry.id)));
  const totals = rows.reduce<{
    students: number;
    classes: number;
    activeEnrollments: number;
    subjectsWithoutTeacher: number;
  }>(
    (acc, entry) => ({
      students: acc.students + Number(entry.students ?? 0),
      classes: acc.classes + Number(entry.classes ?? 0),
      activeEnrollments: acc.activeEnrollments + Number(entry.active_enrollments ?? 0),
      subjectsWithoutTeacher: acc.subjectsWithoutTeacher + Number(entry.subjects_without_teacher ?? 0),
    }),
    { students: 0, classes: 0, activeEnrollments: 0, subjectsWithoutTeacher: 0 },
  );
  return {
    totals,
    units: rows.map((entry) => ({
      id: Number(entry.id),
      name: String(entry.name ?? ''),
      students: Number(entry.students ?? 0),
      classes: Number(entry.classes ?? 0),
      active_enrollments: Number(entry.active_enrollments ?? 0),
      subjects_without_teacher: Number(entry.subjects_without_teacher ?? 0),
    })),
  };
}

export async function unitExists(db: Database, unit: number): Promise<boolean> {
  return exists(db, sql`SELECT EXISTS(SELECT 1 FROM units WHERE id = ${unit})`);
}
