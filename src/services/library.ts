import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly, timestamp } from '../lib/values';
import { requireUnit } from './network';

export interface Book {
  id: number;
  unit: number;
  name: string;
  author: string;
  publisher: string;
  media: string;
  language: string;
  collection: string;
  subject: string;
  digitalUrl: string;
  videoUrl: string;
}

export interface Copy {
  id: number;
  unit: number;
  book: number;
  bookName: string;
  name: string;
  available: boolean;
}

export interface Loan {
  id: number;
  unit: number;
  copy: number;
  copyName: string;
  bookName: string;
  student: number;
  studentName: string;
  dueOn: string | null;
  loanedAt: string | null;
  returnedAt: string | null;
  overdue: boolean;
}

export async function books(db: Database, unit: number, queryText: string): Promise<Book[]> {
  await requireUnit(db, unit);
  const term = `%${clean(queryText).toLowerCase()}%`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, author, publisher, media, language, collection, subject,
           digital_url "digitalUrl", video_url "videoUrl" FROM books
    WHERE unit = ${unit} AND (${term} = '%%' OR lower(name) LIKE ${term} OR lower(author) LIKE ${term} OR lower(subject) LIKE ${term})
    ORDER BY name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    author: String(entry.author ?? ''),
    publisher: String(entry.publisher ?? ''),
    media: String(entry.media ?? ''),
    language: String(entry.language ?? ''),
    collection: String(entry.collection ?? ''),
    subject: String(entry.subject ?? ''),
    digitalUrl: String(entry.digitalUrl ?? ''),
    videoUrl: String(entry.videoUrl ?? ''),
  }));
}

async function createBookImpl(
  db: Database,
  unit: number,
  input: { name: string; author: string; publisher?: string; media?: string; language?: string; collection?: string; subject?: string; digitalUrl?: string; videoUrl?: string },
): Promise<Book> {
  await requireUnit(db, unit);
  const id = await scalar<number>(db, sql`
    INSERT INTO books(unit, name, author, publisher, media, language, collection, subject, digital_url, video_url)
    VALUES (${unit}, ${input.name.trim()}, ${input.author.trim()}, ${clean(input.publisher)}, ${clean(input.media)},
      ${clean(input.language)}, ${clean(input.collection)}, ${clean(input.subject)}, ${clean(input.digitalUrl)},
      ${clean(input.videoUrl)}) RETURNING id
  `);
  return (await books(db, unit, '')).find((entry) => entry.id === Number(id))!;
}

async function updateBookImpl(
  db: Database,
  unit: number,
  id: number,
  input: { name: string; author: string; publisher?: string; media?: string; language?: string; collection?: string; subject?: string; digitalUrl?: string; videoUrl?: string },
): Promise<Book> {
  await requireUnit(db, unit);
  const changed = await scalar<number>(db, sql`
    UPDATE books SET name = ${input.name.trim()}, author = ${input.author.trim()}, publisher = ${clean(input.publisher)},
      media = ${clean(input.media)}, language = ${clean(input.language)}, collection = ${clean(input.collection)},
      subject = ${clean(input.subject)}, digital_url = ${clean(input.digitalUrl)}, video_url = ${clean(input.videoUrl)}
    WHERE unit = ${unit} AND id = ${id} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Obra não encontrada nesta unidade.');
  return (await books(db, unit, '')).find((entry) => entry.id === id)!;
}

export async function copies(db: Database, unit: number): Promise<Copy[]> {
  await requireUnit(db, unit);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT c.id, c.unit, c.book, b.name "bookName", c.name,
           NOT EXISTS(SELECT 1 FROM book_loans l WHERE l.copy = c.id AND l.returned_at IS NULL) available
    FROM book_copies c JOIN books b ON b.id = c.book AND b.unit = c.unit
    WHERE c.unit = ${unit} ORDER BY b.name, c.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    book: Number(entry.book),
    bookName: String(entry.bookName ?? ''),
    name: String(entry.name ?? ''),
    available: Boolean(entry.available),
  }));
}

async function createCopyImpl(db: Database, unit: number, book: number, name: string): Promise<Copy> {
  if (!(await books(db, unit, '')).some((entry) => entry.id === book)) throw new BusinessError('Obra inválida para esta unidade. Selecione uma obra da unidade.');
  const id = await scalar<number>(db, sql`
    INSERT INTO book_copies(unit, book, name) VALUES (${unit}, ${book}, ${name.trim()}) RETURNING id
  `);
  return (await copies(db, unit)).find((entry) => entry.id === Number(id))!;
}

async function updateCopyImpl(db: Database, unit: number, id: number, book: number, name: string): Promise<Copy> {
  if (!(await books(db, unit, '')).some((entry) => entry.id === book)) throw new BusinessError('Obra inválida para esta unidade. Selecione uma obra da unidade.');
  const changed = await scalar<number>(db, sql`
    UPDATE book_copies SET book = ${book}, name = ${name.trim()} WHERE unit = ${unit} AND id = ${id} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Exemplar não encontrado nesta unidade.');
  return (await copies(db, unit)).find((entry) => entry.id === id)!;
}

export async function loans(db: Database, unit: number, openOnly: boolean): Promise<Loan[]> {
  await requireUnit(db, unit);
  const filter = openOnly ? sql` AND l.returned_at IS NULL` : sql``;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT l.id, l.unit, l.copy, c.name "copyName", b.name "bookName", l.student, p.name "studentName",
           l.due_on "dueOn", l.loaned_at "loanedAt", l.returned_at "returnedAt",
           (l.returned_at IS NULL AND l.due_on < current_date) overdue
    FROM book_loans l JOIN book_copies c ON c.id = l.copy AND c.unit = l.unit
    JOIN books b ON b.id = c.book JOIN people p ON p.id = l.student
    WHERE l.unit = ${unit} ${filter} ORDER BY l.loaned_at DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    copy: Number(entry.copy),
    copyName: String(entry.copyName ?? ''),
    bookName: String(entry.bookName ?? ''),
    student: Number(entry.student),
    studentName: String(entry.studentName ?? ''),
    dueOn: dateOnly(entry.dueOn),
    loanedAt: timestamp(entry.loanedAt),
    returnedAt: timestamp(entry.returnedAt),
    overdue: Boolean(entry.overdue),
  }));
}

async function loanImpl(db: Database, unit: number, copy: number, student: number, dueOn: string): Promise<Loan> {
  const target = (await copies(db, unit)).find((entry) => entry.id === copy);
  if (!target) throw new NotFoundError('Exemplar não encontrado.');
  if (!target.available) throw new BusinessError('Exemplar já está emprestado. Escolha outro exemplar ou aguarde a devolução.');
  const validStudent = await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM people WHERE id = ${student} AND unit = ${unit}
      AND (category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = people.id AND pr.role = 'Aluno')))
  `);
  if (!validStudent) throw new BusinessError('Aluno inválido para esta unidade. Selecione um aluno da unidade.');
  const id = await scalar<number>(db, sql`
    INSERT INTO book_loans(unit, copy, student, due_on) VALUES (${unit}, ${copy}, ${student}, ${dueOn}) RETURNING id
  `);
  return (await loans(db, unit, false)).find((entry) => entry.id === Number(id))!;
}

async function giveBackImpl(db: Database, unit: number, loanId: number): Promise<Loan> {
  const changed = await scalar<number>(db, sql`
    UPDATE book_loans SET returned_at = now() WHERE id = ${loanId} AND unit = ${unit} AND returned_at IS NULL RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Empréstimo aberto não encontrado.');
  return (await loans(db, unit, false)).find((entry) => entry.id === loanId)!;
}

export const createBook = withTransaction(createBookImpl);
export const updateBook = withTransaction(updateBookImpl);
export const createCopy = withTransaction(createCopyImpl);
export const updateCopy = withTransaction(updateCopyImpl);
export const loan = withTransaction(loanImpl);
export const giveBack = withTransaction(giveBackImpl);
