import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean } from '../lib/values';
import { requireUnit } from './network';

export const PERSON_ROLES = ['Aluno', 'Responsável', 'Professor', 'Voluntário', 'Funcionário', 'Fornecedor', 'Outro'] as const;

export interface Person {
  id: number;
  unit: number;
  category: string;
  name: string;
  email: string;
  phone: string;
  birth: string;
  education: string;
  contract: string;
  hasPhoto: boolean;
}

export interface PersonInput {
  category: string;
  name: string;
  email?: string;
  phone?: string;
  birth?: string | null;
  education?: string;
  contract?: string;
}

const PERSON_SELECT = sql`
  SELECT id, unit, category, name, coalesce(email, '') email, coalesce(phone, '') phone,
         coalesce(birth, '') birth, coalesce(education, '') education, coalesce(contract, '') contract,
         (photo IS NOT NULL) hasPhoto
`;

function toPerson(entry: Record<string, unknown>): Person {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    category: String(entry.category ?? ''),
    name: String(entry.name ?? ''),
    email: String(entry.email ?? ''),
    phone: String(entry.phone ?? ''),
    birth: String(entry.birth ?? ''),
    education: String(entry.education ?? ''),
    contract: String(entry.contract ?? ''),
    hasPhoto: Boolean(entry.hasphoto ?? entry.hasPhoto),
  };
}

function ageAtToday(birth: string | null | undefined): number | null {
  if (!birth) return null;
  const date = String(birth).slice(0, 10);
  const born = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(born.getTime()) || born.toISOString().slice(0, 10) !== date) return null;
  const today = new Date();
  let age = today.getUTCFullYear() - born.getUTCFullYear();
  if (today.getUTCMonth() < born.getUTCMonth() || (today.getUTCMonth() === born.getUTCMonth() && today.getUTCDate() < born.getUTCDate())) age -= 1;
  return age >= 0 ? age : null;
}

export function requireEducatorAge(birth: string | null | undefined): void {
  if ((ageAtToday(birth) ?? -1) < 16) throw new BusinessError('Professor ou educador deve ter pelo menos 16 anos.');
}

export async function search(
  db: Database,
  unit: number,
  queryText: string,
  category: string,
  missing: string,
): Promise<Person[]> {
  await requireUnit(db, unit);
  const term = `%${clean(queryText).toLowerCase()}%`;
  const rows = await query<Record<string, unknown>>(db, sql`
    ${PERSON_SELECT}
    FROM people
    WHERE unit = ${unit}
      AND (${clean(category)} = '' OR category = ${clean(category)}
        OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = people.id AND pr.role = ${clean(category)}))
      AND (${term} = '%%' OR lower(name) LIKE ${term} OR lower(coalesce(email, '')) LIKE ${term} OR coalesce(phone, '') LIKE ${term})
      AND (${clean(missing)} = '' OR (${clean(missing)} = 'email' AND coalesce(email, '') = '')
        OR (${clean(missing)} = 'phone' AND coalesce(phone, '') = ''))
    ORDER BY name
  `);
  return rows.map(toPerson);
}

export async function requirePerson(db: Database, unit: number, id: number): Promise<Person> {
  const found = await row<Record<string, unknown>>(db, sql`${PERSON_SELECT} FROM people WHERE unit = ${unit} AND id = ${id}`);
  if (!found) throw new NotFoundError('Pessoa não encontrada nesta unidade.');
  return toPerson(found);
}

async function createPersonImpl(db: Database, unit: number, input: PersonInput): Promise<Person> {
  await requireUnit(db, unit);
  if (input.category.trim() === 'Professor') requireEducatorAge(input.birth);
  const id = await scalar<number>(db, sql`
    INSERT INTO people(unit, category, name, email, phone, birth, education, contract)
    VALUES (${unit}, ${input.category.trim()}, ${input.name.trim()}, ${clean(input.email)}, ${clean(input.phone)},
      ${input.birth ?? ''}, ${clean(input.education)}, ${clean(input.contract)}) RETURNING id
  `);
  return requirePerson(db, unit, Number(id));
}

async function updatePersonImpl(db: Database, unit: number, id: number, input: PersonInput): Promise<Person> {
  const current = await requirePerson(db, unit, id);
  if (current.category !== input.category) {
    throw new BusinessError('A categoria deste cadastro não pode ser alterada sem revisar seus vínculos. Remova os vínculos ou crie outro cadastro.');
  }
  if (input.category.trim() === 'Professor') requireEducatorAge(input.birth);
  await db.execute(sql`
    UPDATE people SET category = ${input.category.trim()}, name = ${input.name.trim()}, email = ${clean(input.email)},
      phone = ${clean(input.phone)}, birth = ${input.birth ?? ''},
      education = ${input.education == null ? current.education : clean(input.education)},
      contract = ${input.contract == null ? current.contract : clean(input.contract)}
    WHERE unit = ${unit} AND id = ${id}
  `);
  return requirePerson(db, unit, id);
}

export async function roles(db: Database, unit: number, id: number): Promise<string[]> {
  const person = await requirePerson(db, unit, id);
  const result = new Set<string>([person.category]);
  const rows = await query<Record<string, unknown>>(db, sql`SELECT role FROM person_roles WHERE person = ${id} ORDER BY role`);
  for (const entry of rows) result.add(String(entry.role));
  return [...result];
}

async function changeRoleImpl(db: Database, unit: number, id: number, role: string): Promise<Person> {
  const person = await requirePerson(db, unit, id);
  if (!PERSON_ROLES.includes(role as (typeof PERSON_ROLES)[number])) throw new BusinessError('Papel inválido. Escolha um dos papéis disponíveis na lista.');
  if (role === 'Professor') {
    const currentRoles = await roles(db, unit, id);
    if (currentRoles.includes('Aluno') || currentRoles.includes('Fornecedor')) {
      throw new BusinessError('Não é possível tornar educador alguém com papel Aluno ou Fornecedor. Altere o papel atual antes de continuar.');
    }
    requireEducatorAge(person.birth);
  }
  if (role === 'Aluno' && person.birth.trim() === '') throw new BusinessError('Complete o nascimento antes de vincular como participante.');
  if (person.category !== role) {
    await db.execute(sql`UPDATE people SET category = ${role} WHERE unit = ${unit} AND id = ${id}`);
    await db.execute(sql`DELETE FROM person_roles WHERE person = ${id} AND role IN (${person.category}, ${role})`);
  }
  return requirePerson(db, unit, id);
}

async function addRolesImpl(db: Database, unit: number, id: number, input: string[] | null | undefined): Promise<string[]> {
  const person = await requirePerson(db, unit, id);
  if (!input) throw new BusinessError('Selecione os papéis.');
  for (const role of input) {
    if (!PERSON_ROLES.includes(role as (typeof PERSON_ROLES)[number])) throw new BusinessError('Papel inválido. Escolha um dos papéis disponíveis na lista.');
    if (role === 'Aluno' && person.birth.trim() === '') throw new BusinessError('Complete o nascimento antes de vincular como participante.');
    if (role === 'Professor') requireEducatorAge(person.birth);
    await db.execute(sql`INSERT INTO person_roles(person, role) VALUES (${id}, ${role}) ON CONFLICT DO NOTHING`);
  }
  return roles(db, unit, id);
}

export async function savePhoto(db: Database, unit: number, id: number, file: File | null): Promise<void> {
  await requirePerson(db, unit, id);
  const photo = await readPhoto(file);
  const changed = await scalar<number>(db, sql`
    UPDATE people SET photo = ${photo.data}, photo_mime = ${photo.mimeType}, photo_updated_at = now()
    WHERE unit = ${unit} AND id = ${id} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Pessoa não encontrada nesta unidade.');
}

export async function photo(db: Database, unit: number, id: number): Promise<{ data: Uint8Array; mimeType: string }> {
  await requirePerson(db, unit, id);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT photo data, photo_mime mime_type FROM people WHERE unit = ${unit} AND id = ${id} AND photo IS NOT NULL
  `);
  if (!found) throw new NotFoundError('Esta pessoa ainda não possui foto. Envie uma imagem no cadastro.');
  return { data: toBytes(found.data), mimeType: String(found.mime_type ?? 'application/octet-stream') };
}

export async function removePhoto(db: Database, unit: number, id: number): Promise<void> {
  await requirePerson(db, unit, id);
  await db.execute(sql`UPDATE people SET photo = NULL, photo_mime = '', photo_updated_at = now() WHERE unit = ${unit} AND id = ${id}`);
}

export async function duplicateContacts(db: Database, unit: number): Promise<Person[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT p.id, p.unit, p.category, p.name, coalesce(p.email, '') email, coalesce(p.phone, '') phone,
           coalesce(p.birth, '') birth, coalesce(p.education, '') education, coalesce(p.contract, '') contract,
           (p.photo IS NOT NULL) hasPhoto
    FROM people p WHERE p.unit = ${unit} AND (
      (coalesce(p.email, '') <> '' AND EXISTS (SELECT 1 FROM people x WHERE x.unit = p.unit AND x.id <> p.id AND lower(x.email) = lower(p.email)))
      OR (coalesce(p.phone, '') <> '' AND EXISTS (SELECT 1 FROM people x WHERE x.unit = p.unit AND x.id <> p.id AND x.phone = p.phone)))
    ORDER BY p.name
  `);
  return rows.map(toPerson);
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array();
}

async function readPhoto(file: File | null): Promise<{ data: Uint8Array; mimeType: string }> {
  if (!file || file.size === 0) throw new BusinessError('Selecione uma imagem.');
  if (file.size > 2 * 1024 * 1024) throw new BusinessError('A foto deve ter no máximo 2 MB. Envie uma imagem menor.');
  const mime = clean(file.type).toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) throw new BusinessError('Envie uma imagem JPEG, PNG ou WebP.');
  return { data: new Uint8Array(await file.arrayBuffer()), mimeType: mime };
}

export const createPerson = withTransaction(createPersonImpl);
export const updatePerson = withTransaction(updatePersonImpl);
export const addRoles = withTransaction(addRolesImpl);
export const changeRole = withTransaction(changeRoleImpl);
