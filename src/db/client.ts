import postgres from 'postgres';
import { drizzle, type PostgresJsDatabase } from 'drizzle-orm/postgres-js';
import { sql, type SQL } from 'drizzle-orm';
import * as schema from './schema';

export type Database = PostgresJsDatabase<typeof schema>;

export interface DbHandle {
  db: Database;
  close: () => Promise<void>;
}

export function createDb(connectionString: string): DbHandle {
  const client = postgres(connectionString, {
    max: 1,
    fetch_types: false,
    prepare: false,
    connection: { options: '-c search_path=asu' },
  });
  return {
    db: drizzle(client, { schema }),
    close: () => client.end({ timeout: 5 }),
  };
}

export function transaction<T>(db: Database, fn: (tx: Database) => Promise<T>): Promise<T> {
  return db.transaction((tx) => fn(tx as unknown as Database));
}

export function withTransaction<A extends unknown[], R>(
  fn: (db: Database, ...args: A) => Promise<R>,
): (db: Database, ...args: A) => Promise<R> {
  return (db, ...args) => transaction(db, (txDb) => fn(txDb, ...args));
}

export async function rows<T = Record<string, unknown>>(db: Database, statement: SQL): Promise<T[]> {
  const result = await db.execute(statement);
  return Array.from(result as unknown as T[]);
}

export async function row<T = Record<string, unknown>>(db: Database, statement: SQL): Promise<T | null> {
  const result = await rows<T>(db, statement);
  return result.length ? result[0] : null;
}

export const query = rows;

export async function scalar<T>(db: Database, statement: SQL): Promise<T | null> {
  const result = await row<Record<string, unknown>>(db, statement);
  if (!result) return null;
  const values = Object.values(result);
  return (values.length ? (values[0] as T) : null) ?? null;
}

export async function returningId(db: Database, statement: SQL): Promise<number> {
  const result = await scalar<unknown>(db, statement);
  const id = Number(result);
  if (!Number.isFinite(id)) throw new Error('A operação não retornou um identificador.');
  return id;
}

export async function exists(db: Database, statement: SQL): Promise<boolean> {
  return Boolean(await scalar<boolean>(db, statement));
}

export { sql };
