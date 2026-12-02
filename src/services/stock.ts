import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, timestamp } from '../lib/values';
import { requireUnit } from './network';

export interface Item {
  id: number;
  unit: number;
  name: string;
  code: string;
  measure: string;
  balance: number;
  variations: string[];
}

export interface Movement {
  id: number;
  unit: number;
  item: number;
  itemName: string;
  delta: number;
  note: string;
  purpose: string;
  recipientType: string;
  person: number | null;
  recipientReference: string;
  createdAt: string | null;
}

export interface MovementInput {
  item: number;
  direction: string;
  quantity: number;
  note?: string;
  purpose?: string;
  recipientType?: string;
  person?: number | null;
  recipientReference?: string;
}

function normalizeVariations(value: unknown): string[] {
  let parsed: unknown = value;
  if (typeof parsed === 'string') {
    try { parsed = JSON.parse(parsed); } catch { parsed = []; }
  }
  const list = Array.isArray(parsed) ? parsed : [];
  return [...new Set(list.map((entry) => String(entry).trim()).filter(Boolean))].slice(0, 50);
}

async function hasVariationsColumn(db: Database): Promise<boolean> {
  return Boolean(await scalar<boolean>(db, sql`
    SELECT EXISTS(
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'stock_items' AND column_name = 'variations'
    )
  `));
}

async function ensureVariationsColumn(db: Database): Promise<boolean> {
  if (await hasVariationsColumn(db)) return true;
  try {
    await db.execute(sql`ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS variations jsonb NOT NULL DEFAULT '[]'::jsonb`);
    return await hasVariationsColumn(db);
  } catch {
    return false;
  }
}

export async function items(db: Database, unit: number): Promise<Item[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT i.id, i.unit, i.name, i.code, i.measure,
           coalesce(max(to_jsonb(i)->>'variations'), '[]') variations,
           coalesce(sum(m.delta), 0) balance
    FROM stock_items i LEFT JOIN stock_movements m ON m.item = i.id AND m.unit = i.unit
    WHERE i.unit = ${unit} GROUP BY i.id ORDER BY i.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    code: String(entry.code ?? ''),
    measure: String(entry.measure ?? ''),
    balance: Number(entry.balance ?? 0),
    variations: normalizeVariations(entry.variations),
  }));
}

async function createItemImpl(db: Database, unit: number, name: string, code: string, measure: string, variations: unknown = []): Promise<Item> {
  await requireUnit(db, unit);
  const list = normalizeVariations(variations);
  const withVariations = list.length ? await ensureVariationsColumn(db) : await hasVariationsColumn(db);
  if (!withVariations && list.length) throw new BusinessError('A coluna de variações ainda não foi aplicada no banco. Aplique a migration 20261130210000_stock_variations.sql.');
  const id = withVariations
    ? (await scalar<number>(db, sql`
        INSERT INTO stock_items(unit, name, code, measure, variations)
        VALUES (${unit}, ${name.trim()}, ${code.trim()}, ${measure.trim()}, ${JSON.stringify(list)}::jsonb)
        RETURNING id
      `))!
    : (await scalar<number>(db, sql`
        INSERT INTO stock_items(unit, name, code, measure)
        VALUES (${unit}, ${name.trim()}, ${code.trim()}, ${measure.trim()}) RETURNING id
      `))!;
  return (await items(db, unit)).find((entry) => entry.id === Number(id))!;
}

async function updateItemImpl(db: Database, unit: number, id: number, name: string, code: string, measure: string, variations: unknown = []): Promise<Item> {
  await requireUnit(db, unit);
  const list = normalizeVariations(variations);
  const withVariations = list.length ? await ensureVariationsColumn(db) : await hasVariationsColumn(db);
  if (!withVariations && list.length) throw new BusinessError('A coluna de variações ainda não foi aplicada no banco. Aplique a migration 20261130210000_stock_variations.sql.');
  const changed = withVariations
    ? await scalar<number>(db, sql`
        UPDATE stock_items
        SET name = ${name.trim()}, code = ${code.trim()}, measure = ${measure.trim()},
            variations = ${JSON.stringify(list)}::jsonb
        WHERE unit = ${unit} AND id = ${id} RETURNING id
      `)
    : await scalar<number>(db, sql`
        UPDATE stock_items SET name = ${name.trim()}, code = ${code.trim()}, measure = ${measure.trim()}
        WHERE unit = ${unit} AND id = ${id} RETURNING id
      `);
  if (changed == null) throw new NotFoundError('Material não encontrado nesta unidade.');
  return (await items(db, unit)).find((entry) => entry.id === id)!;
}

export async function movements(db: Database, unit: number): Promise<Movement[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT m.id, m.unit, m.item, i.name "itemName", m.delta, m.note, m.purpose,
           m.recipient_type "recipientType", m.person, m.recipient_reference "recipientReference", m.created_at "createdAt"
    FROM stock_movements m JOIN stock_items i ON i.id = m.item AND i.unit = m.unit
    WHERE m.unit = ${unit} ORDER BY m.id DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    item: Number(entry.item),
    itemName: String(entry.itemName ?? ''),
    delta: Number(entry.delta ?? 0),
    note: String(entry.note ?? ''),
    purpose: String(entry.purpose ?? ''),
    recipientType: String(entry.recipientType ?? ''),
    person: entry.person == null ? null : Number(entry.person),
    recipientReference: String(entry.recipientReference ?? ''),
    createdAt: timestamp(entry.createdAt),
  }));
}

export async function move(db: Database, unit: number, input: MovementInput): Promise<Movement> {
  const item = (await items(db, unit)).find((entry) => entry.id === input.item);
  if (!item) throw new NotFoundError('Material não encontrado.');
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    await txDb.execute(sql`SELECT pg_advisory_xact_lock(${item.id})`);
    const balance = Number(await scalar<number>(txDb, sql`
      SELECT coalesce(sum(delta), 0) FROM stock_movements WHERE unit = ${unit} AND item = ${item.id}
    `));
    let delta: number;
    if (input.direction === 'Entrada') delta = input.quantity;
    else if (input.direction === 'Saída') delta = -input.quantity;
    else throw new BusinessError('Movimento deve ser Entrada ou Saída.');
    if (balance + delta < 0) throw new BusinessError(`Saldo insuficiente. Disponível: ${balance}.`);
    const purpose = input.purpose == null || input.purpose === '' ? 'Movimento' : input.purpose;
    if (!['Movimento', 'Consumo interno', 'Ajuste', 'Distribuição'].includes(purpose)) throw new BusinessError('Finalidade inválida.');
    if (purpose === 'Distribuição') {
      if (input.direction !== 'Saída') throw new BusinessError('Distribuição exige saída de estoque.');
      if (!['Pessoa', 'Família', 'Grupo', 'Evento', 'Outro'].includes(clean(input.recipientType))) throw new BusinessError('Informe o tipo de destinatário.');
      if (input.recipientType === 'Pessoa') {
        if (input.person == null || !(await exists(txDb, sql`SELECT EXISTS(SELECT 1 FROM people WHERE unit = ${unit} AND id = ${input.person})`))) {
          throw new BusinessError('Selecione uma pessoa desta unidade.');
        }
      } else if (clean(input.recipientReference) === '') {
        throw new BusinessError('Identifique o destinatário ou evento da entrega.');
      }
    }
    const id = await scalar<number>(txDb, sql`
      INSERT INTO stock_movements(unit, item, delta, note, purpose, recipient_type, person, recipient_reference)
      VALUES (${unit}, ${item.id}, ${delta}, ${clean(input.note)}, ${purpose},
        ${purpose === 'Distribuição' ? clean(input.recipientType) : ''},
        ${purpose === 'Distribuição' && input.recipientType === 'Pessoa' ? input.person : null},
        ${purpose === 'Distribuição' ? clean(input.recipientReference) : ''}) RETURNING id
    `);
    return (await movements(txDb, unit)).find((entry) => entry.id === Number(id))!;
  });
}

export const createItem = withTransaction(createItemImpl);
export const updateItem = withTransaction(updateItemImpl);
