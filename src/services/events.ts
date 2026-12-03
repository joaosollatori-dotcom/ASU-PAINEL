import { query, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, timestamp } from '../lib/values';
import { requireUnit } from './network';

export interface UnitEvent {
  id: number;
  unit: number;
  title: string;
  description: string;
  startsAt: string | null;
  endsAt: string | null;
  location: string;
  status: string;
  checklist: string;
  createdAt: string | null;
}

export interface EventInput {
  title: string;
  description?: string;
  startsAt?: string;
  endsAt?: string;
  location?: string;
  status?: string;
  checklist?: string;
}

export async function list(db: Database, unit: number): Promise<UnitEvent[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, title, description, starts_at "startsAt", ends_at "endsAt", location, status, checklist,
           created_at "createdAt"
    FROM unit_events WHERE unit = ${unit} ORDER BY starts_at DESC NULLS LAST, created_at DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    title: String(entry.title ?? ''),
    description: String(entry.description ?? ''),
    startsAt: timestamp(entry.startsAt),
    endsAt: timestamp(entry.endsAt),
    location: String(entry.location ?? ''),
    status: String(entry.status ?? ''),
    checklist: String(entry.checklist ?? ''),
    createdAt: timestamp(entry.createdAt),
  }));
}

async function createImpl(db: Database, unit: number, input: EventInput): Promise<UnitEvent> {
  await requireUnit(db, unit);
  validate(input);
  const id = await scalar<number>(db, sql`
    INSERT INTO unit_events(unit, title, description, starts_at, ends_at, location, status, checklist)
    VALUES (${unit}, ${input.title.trim()}, ${clean(input.description)}, ${instant(input.startsAt)},
      ${instant(input.endsAt)}, ${clean(input.location)}, ${status(input.status)}, ${clean(input.checklist)}) RETURNING id
  `);
  return (await list(db, unit)).find((entry) => entry.id === Number(id))!;
}

async function updateImpl(db: Database, unit: number, id: number, input: EventInput): Promise<UnitEvent> {
  await requireUnit(db, unit);
  validate(input);
  const changed = await scalar<number>(db, sql`
    UPDATE unit_events SET title = ${input.title.trim()}, description = ${clean(input.description)},
      starts_at = ${instant(input.startsAt)}, ends_at = ${instant(input.endsAt)}, location = ${clean(input.location)},
      status = ${status(input.status)}, checklist = ${clean(input.checklist)}, updated_at = now()
    WHERE unit = ${unit} AND id = ${id} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Evento não encontrado nesta unidade.');
  return (await list(db, unit)).find((entry) => entry.id === id)!;
}

async function removeImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireUnit(db, unit);
  const changed = await scalar<number>(db, sql`DELETE FROM unit_events WHERE unit = ${unit} AND id = ${id} RETURNING id`);
  if (changed == null) throw new NotFoundError('Evento não encontrado nesta unidade.');
}

function validate(input: EventInput): void {
  if (!input || !input.title || input.title.trim() === '') throw new BusinessError('Informe o nome do evento.');
}

function instant(value: string | undefined): string | null {
  if (value == null || value.trim() === '') return null;
  const text = value.trim();
  let date = new Date(text);
  if (Number.isNaN(date.getTime())) date = new Date(`${text}Z`);
  if (Number.isNaN(date.getTime())) throw new BusinessError('Data ou hora do evento inválida. Informe data e hora válidas.');
  return date.toISOString();
}

function status(value: string | undefined): string {
  const selected = value == null || value.trim() === '' ? 'PLANEJADO' : value.trim().toUpperCase();
  if (!['PLANEJADO', 'EM_ANDAMENTO', 'CONCLUIDO', 'CANCELADO'].includes(selected)) throw new BusinessError('Situação do evento inválida. Escolha Planejado, Em andamento, Concluído ou Cancelado.');
  return selected;
}

export const create = withTransaction(createImpl);
export const update = withTransaction(updateImpl);
export const remove = withTransaction(removeImpl);
