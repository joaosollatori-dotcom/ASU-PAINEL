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
  audience: string;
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

async function hasAudienceColumn(db: Database): Promise<boolean> {
  return Boolean(await scalar<boolean>(db, sql`
    SELECT EXISTS(
      SELECT 1 FROM information_schema.columns
      WHERE table_schema = current_schema() AND table_name = 'stock_items' AND column_name = 'audience'
    )
  `));
}

async function ensureAudienceColumn(db: Database): Promise<boolean> {
  if (await hasAudienceColumn(db)) return true;
  try {
    await db.execute(sql`ALTER TABLE stock_items ADD COLUMN IF NOT EXISTS audience TEXT NOT NULL DEFAULT 'Para alunos'`);
    return await hasAudienceColumn(db);
  } catch {
    return false;
  }
}

function itemAudience(value: unknown): string {
  const audience = clean(value);
  return ['Para alunos', 'Uso interno', 'Geral'].includes(audience) ? audience : 'Para alunos';
}

function validateAudience(value: unknown): string {
  const audience = clean(value || 'Para alunos');
  if (!['Para alunos', 'Uso interno', 'Geral'].includes(audience)) {
    throw new BusinessError('Destinação do material inválida. Escolha Para alunos, Uso interno ou Geral.');
  }
  return audience;
}

export async function items(db: Database, unit: number): Promise<Item[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT i.id, i.unit, i.name, i.code, i.measure,
           coalesce(max(to_jsonb(i)->>'audience'), 'Para alunos') audience,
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
    audience: itemAudience(entry.audience),
    balance: Number(entry.balance ?? 0),
    variations: normalizeVariations(entry.variations),
  }));
}

async function createItemImpl(db: Database, unit: number, name: string, code: string, measure: string, variations: unknown = [], audienceValue: unknown = 'Para alunos'): Promise<Item> {
  await requireUnit(db, unit);
  const list = normalizeVariations(variations);
  const audience = validateAudience(audienceValue);
  const withVariations = list.length ? await ensureVariationsColumn(db) : await hasVariationsColumn(db);
  if (!withVariations && list.length) throw new BusinessError('A coluna de variações ainda não foi aplicada no banco. Aplique a migration 20261130210000_stock_variations.sql.');
  const withAudience = await ensureAudienceColumn(db);
  const requestedCode = clean(code).trim();
  const codeValue = requestedCode || `AUTO-${Date.now()}-${Math.floor(Math.random() * 1000000)}`;
  const id = withVariations && withAudience
    ? (await scalar<number>(db, sql`
        INSERT INTO stock_items(unit, name, code, measure, variations, audience)
        VALUES (${unit}, ${name.trim()}, ${codeValue}, ${measure.trim()}, ${JSON.stringify(list)}::jsonb, ${audience})
        RETURNING id
      `))!
    : withVariations
    ? (await scalar<number>(db, sql`
        INSERT INTO stock_items(unit, name, code, measure, variations)
        VALUES (${unit}, ${name.trim()}, ${codeValue}, ${measure.trim()}, ${JSON.stringify(list)}::jsonb) RETURNING id
      `))!
    : withAudience
    ? (await scalar<number>(db, sql`
        INSERT INTO stock_items(unit, name, code, measure, audience)
        VALUES (${unit}, ${name.trim()}, ${codeValue}, ${measure.trim()}, ${audience}) RETURNING id
      `))!
    : (await scalar<number>(db, sql`
        INSERT INTO stock_items(unit, name, code, measure)
        VALUES (${unit}, ${name.trim()}, ${codeValue}, ${measure.trim()}) RETURNING id
      `))!;
  if (!requestedCode) {
    await db.execute(sql`UPDATE stock_items SET code = ${`MAT-${String(Number(id)).padStart(4, '0')}`} WHERE unit = ${unit} AND id = ${id}`);
  }
  return (await items(db, unit)).find((entry) => entry.id === Number(id))!;
}

async function updateItemImpl(db: Database, unit: number, id: number, name: string, code: string, measure: string, variations: unknown = [], audienceValue: unknown = 'Para alunos'): Promise<Item> {
  await requireUnit(db, unit);
  const list = normalizeVariations(variations);
  const audience = validateAudience(audienceValue);
  const withVariations = list.length ? await ensureVariationsColumn(db) : await hasVariationsColumn(db);
  if (!withVariations && list.length) throw new BusinessError('A coluna de variações ainda não foi aplicada no banco. Aplique a migration 20261130210000_stock_variations.sql.');
  const withAudience = await ensureAudienceColumn(db);
  let changed: number | null = null;
  if (withVariations && withAudience) {
    changed = await scalar<number>(db, sql`
      UPDATE stock_items
      SET name = ${name.trim()}, code = ${code.trim()}, measure = ${measure.trim()},
          variations = ${JSON.stringify(list)}::jsonb, audience = ${audience}
      WHERE unit = ${unit} AND id = ${id} RETURNING id
    `);
  } else if (withVariations) {
    changed = await scalar<number>(db, sql`
      UPDATE stock_items
      SET name = ${name.trim()}, code = ${code.trim()}, measure = ${measure.trim()},
          variations = ${JSON.stringify(list)}::jsonb
      WHERE unit = ${unit} AND id = ${id} RETURNING id
    `);
  } else if (withAudience) {
    changed = await scalar<number>(db, sql`
      UPDATE stock_items
      SET name = ${name.trim()}, code = ${code.trim()}, measure = ${measure.trim()}, audience = ${audience}
      WHERE unit = ${unit} AND id = ${id} RETURNING id
    `);
  } else {
    changed = await scalar<number>(db, sql`
      UPDATE stock_items SET name = ${name.trim()}, code = ${code.trim()}, measure = ${measure.trim()}
      WHERE unit = ${unit} AND id = ${id} RETURNING id
    `);
  }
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

interface ResolvedMovement {
  item: number;
  delta: number;
  purpose: string;
  recipientType: string;
  person: number | null;
  recipientReference: string;
}

async function resolveMovement(db: Database, unit: number, input: MovementInput, currentId: number | null): Promise<ResolvedMovement> {
  const item = (await items(db, unit)).find((entry) => entry.id === input.item);
  if (!item) throw new NotFoundError('Material não encontrado.');
  await db.execute(sql`SELECT pg_advisory_xact_lock(${item.id})`);
  const balance = Number(await scalar<number>(db, currentId == null
    ? sql`SELECT coalesce(sum(delta), 0) FROM stock_movements WHERE unit = ${unit} AND item = ${item.id}`
    : sql`SELECT coalesce(sum(delta), 0) FROM stock_movements WHERE unit = ${unit} AND item = ${item.id} AND id <> ${currentId}`));
  let delta: number;
  if (input.direction === 'Entrada') delta = input.quantity;
  else if (input.direction === 'Saída') delta = -input.quantity;
  else throw new BusinessError('Movimento deve ser Entrada ou Saída. Selecione uma dessas opções.');
  if (balance + delta < 0) throw new BusinessError(`Saldo insuficiente. Disponível: ${balance}. Ajuste a quantidade ou registre uma entrada.`);
  const purpose = input.purpose == null || input.purpose === '' ? 'Movimento' : input.purpose;
  if (!['Movimento', 'Consumo interno', 'Ajuste', 'Distribuição'].includes(purpose)) throw new BusinessError('Finalidade inválida. Escolha Movimento, Consumo interno, Ajuste ou Distribuição.');
  let recipientType = '';
  let person: number | null = null;
  let recipientReference = '';
  if (purpose === 'Distribuição') {
    if (input.direction !== 'Saída') throw new BusinessError('Distribuição exige saída de estoque. Selecione a direção Saída.');
    if (!['Pessoa', 'Família', 'Grupo', 'Evento', 'Outro'].includes(clean(input.recipientType))) throw new BusinessError('Informe o tipo de destinatário.');
    if (input.recipientType === 'Pessoa') {
      if (input.person == null || !(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM people WHERE unit = ${unit} AND id = ${input.person})`))) {
        throw new BusinessError('Selecione uma pessoa desta unidade.');
      }
      person = input.person;
    } else if (clean(input.recipientReference) === '') {
      throw new BusinessError('Identifique o destinatário ou evento da entrega. Preencha o campo correspondente.');
    }
    recipientType = clean(input.recipientType);
    recipientReference = clean(input.recipientReference);
  }
  return { item: item.id, delta, purpose, recipientType, person, recipientReference };
}

export async function move(db: Database, unit: number, input: MovementInput): Promise<Movement> {
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const resolved = await resolveMovement(txDb, unit, input, null);
    const id = await scalar<number>(txDb, sql`
      INSERT INTO stock_movements(unit, item, delta, note, purpose, recipient_type, person, recipient_reference)
      VALUES (${unit}, ${resolved.item}, ${resolved.delta}, ${clean(input.note)}, ${resolved.purpose},
        ${resolved.recipientType}, ${resolved.person}, ${resolved.recipientReference}) RETURNING id
    `);
    return (await movements(txDb, unit)).find((entry) => entry.id === Number(id))!;
  });
}

export async function updateMovement(db: Database, unit: number, id: number, input: MovementInput): Promise<Movement> {
  await requireUnit(db, unit);
  const current = (await movements(db, unit)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Movimentação não encontrada nesta unidade.');
  return db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    const resolved = await resolveMovement(txDb, unit, input, id);
    const changed = await scalar<number>(txDb, sql`
      UPDATE stock_movements
      SET item = ${resolved.item}, delta = ${resolved.delta}, note = ${clean(input.note)},
          purpose = ${resolved.purpose}, recipient_type = ${resolved.recipientType},
          person = ${resolved.person}, recipient_reference = ${resolved.recipientReference}
      WHERE unit = ${unit} AND id = ${id} RETURNING id
    `);
    if (changed == null) throw new NotFoundError('Movimentação não encontrada nesta unidade.');
    return (await movements(txDb, unit)).find((entry) => entry.id === id)!;
  });
}

export async function removeMovement(db: Database, unit: number, id: number): Promise<void> {
  await requireUnit(db, unit);
  const current = (await movements(db, unit)).find((entry) => entry.id === id);
  if (!current) throw new NotFoundError('Movimentação não encontrada nesta unidade.');
  await db.transaction(async (tx) => {
    const txDb = tx as unknown as Database;
    await txDb.execute(sql`SELECT pg_advisory_xact_lock(${current.item})`);
    const balance = Number(await scalar<number>(txDb, sql`
      SELECT coalesce(sum(delta), 0) FROM stock_movements WHERE unit = ${unit} AND item = ${current.item}
    `));
    if (balance - current.delta < 0) throw new BusinessError('Excluir esta movimentação deixaria o saldo do material negativo. Registre a correção antes de apagar.');
    await txDb.execute(sql`DELETE FROM stock_movements WHERE unit = ${unit} AND id = ${id}`);
  });
}

async function removeItemImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireUnit(db, unit);
  const target = (await items(db, unit)).find((entry) => entry.id === id);
  if (!target) throw new NotFoundError('Material não encontrado nesta unidade.');
  const hasMovements = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM stock_movements WHERE unit = ${unit} AND item = ${id})
  `);
  const hasUniforms = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM uniform_requests WHERE unit = ${unit} AND stock_item = ${id})
  `);
  if (hasMovements || hasUniforms) throw new BusinessError('Este material possui movimentações ou solicitações de uniforme vinculadas e não pode ser excluído. Edite o material ou remova os vínculos antes.');
  await db.execute(sql`DELETE FROM stock_items WHERE unit = ${unit} AND id = ${id}`);
}

export const createItem = withTransaction((db: Database, unit: number, name: string, code: string, measure: string, variations: unknown = [], audience: string = 'Para alunos') => createItemImpl(db, unit, name, code, measure, variations, audience));
export const updateItem = withTransaction((db: Database, unit: number, id: number, name: string, code: string, measure: string, variations: unknown = [], audience: string = 'Para alunos') => updateItemImpl(db, unit, id, name, code, measure, variations, audience));
export const removeItem = withTransaction(removeItemImpl);
