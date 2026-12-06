import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { blank, clean, dateOnly, timestamp } from '../lib/values';
import { requireUnit } from './network';

export interface GalleryItem {
  id: number;
  unit: number;
  eventId: number | null;
  eventTitle: string;
  title: string;
  description: string;
  eventDate: string | null;
  mediaType: string;
  mimeType: string;
  hasFile: boolean;
  url: string;
  createdAt: string | null;
}

export interface GalleryInput {
  title: string;
  description?: string;
  eventDate?: string;
  eventId?: number | null;
  mediaType?: string;
  url?: string;
}

export async function list(db: Database, unit: number, eventId: number | null): Promise<GalleryItem[]> {
  await requireUnit(db, unit);
  const filter = eventId == null ? sql`` : sql` AND g.event_id = ${eventId}`;
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT g.id, g.unit, g.event_id "eventId", e.title "eventTitle", g.title, g.description, g.event_date "eventDate",
           g.media_type "mediaType", g.mime_type "mimeType", (g.data IS NOT NULL) "hasFile", g.url, g.created_at "createdAt"
    FROM unit_gallery g LEFT JOIN unit_events e ON e.id = g.event_id
    WHERE g.unit = ${unit} ${filter} ORDER BY g.event_date DESC NULLS LAST, g.created_at DESC
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    eventId: entry.eventId == null ? null : Number(entry.eventId),
    eventTitle: String(entry.eventTitle ?? ''),
    title: String(entry.title ?? ''),
    description: String(entry.description ?? ''),
    eventDate: dateOnly(entry.eventDate),
    mediaType: String(entry.mediaType ?? ''),
    mimeType: String(entry.mimeType ?? ''),
    hasFile: Boolean(entry.hasFile),
    url: String(entry.url ?? ''),
    createdAt: timestamp(entry.createdAt),
  }));
}

async function createImpl(db: Database, unit: number, input: GalleryInput, file: File | null): Promise<GalleryItem> {
  await requireUnit(db, unit);
  if (!input || blank(input.title)) throw new BusinessError('Informe um título para a mídia.');
  const mediaType = clean(input.mediaType).toUpperCase();
  if (!['IMAGE', 'VIDEO'].includes(mediaType)) throw new BusinessError('Tipo de mídia inválido. Escolha Imagem ou Vídeo.');
  if (input.eventId != null) {
    const event = await exists(db, sql`SELECT EXISTS(SELECT 1 FROM unit_events WHERE id = ${input.eventId} AND unit = ${unit})`);
    if (!event) throw new BusinessError('Evento inválido para esta unidade. Selecione um evento da unidade.');
  }
  let data: Uint8Array | null = null;
  let mime = '';
  const url = clean(input.url);
  if (file && file.size > 0) {
    const limit = mediaType === 'IMAGE' ? 5 * 1024 * 1024 : 50 * 1024 * 1024;
    if (file.size > limit) {
      throw new BusinessError(mediaType === 'IMAGE'
        ? 'A imagem deve ter no máximo 5 MB. Envie um arquivo menor.'
        : 'O vídeo deve ter no máximo 50 MB. Envie um arquivo menor.');
    }
    mime = clean(file.type).toLowerCase();
    const allowed = mediaType === 'IMAGE'
      ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/svg+xml']
      : ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-msvideo', 'video/mpeg'];
    if (!allowed.includes(mime)) {
      throw new BusinessError(mediaType === 'IMAGE'
        ? 'Envie uma imagem JPEG, PNG, WebP, GIF, BMP ou SVG.'
        : 'Envie um vídeo MP4, WebM, OGG, MOV, AVI ou MPEG.');
    }
    data = new Uint8Array(await file.arrayBuffer());
  } else if (!validUrl(url)) {
    throw new BusinessError(mediaType === 'IMAGE'
      ? 'Envie uma imagem ou informe uma URL de imagem.'
      : 'Envie um vídeo ou informe uma URL de vídeo.');
  }
  const eventDate = parseDate(input.eventDate);
  const id = await scalar<number>(db, sql`
    INSERT INTO unit_gallery(unit, event_id, title, description, event_date, media_type, url, mime_type, data)
    VALUES (${unit}, ${input.eventId ?? null}, ${input.title.trim()}, ${clean(input.description)}, ${eventDate},
      ${mediaType}, ${url}, ${mime}, ${data}) RETURNING id
  `);
  return (await list(db, unit, null)).find((entry) => entry.id === Number(id))!;
}

async function updateImpl(db: Database, unit: number, id: number, input: GalleryInput, file: File | null): Promise<GalleryItem> {
  await requireUnit(db, unit);
  if (!input || blank(input.title)) throw new BusinessError('Informe um título para a mídia.');
  const current = await row<Record<string, unknown>>(db, sql`
    SELECT data, url, mime_type "mimeType" FROM unit_gallery WHERE unit = ${unit} AND id = ${id}
  `);
  if (!current) throw new NotFoundError('Mídia não encontrada nesta unidade.');
  const mediaType = clean(input.mediaType).toUpperCase();
  if (!['IMAGE', 'VIDEO'].includes(mediaType)) throw new BusinessError('Tipo de mídia inválido. Escolha Imagem ou Vídeo.');
  if (input.eventId != null) {
    const event = await exists(db, sql`SELECT EXISTS(SELECT 1 FROM unit_events WHERE id = ${input.eventId} AND unit = ${unit})`);
    if (!event) throw new BusinessError('Evento inválido para esta unidade. Selecione um evento da unidade.');
  }
  let data: Uint8Array | null = null;
  let mime = '';
  const url = clean(input.url);
  if (file && file.size > 0) {
    const limit = mediaType === 'IMAGE' ? 5 * 1024 * 1024 : 50 * 1024 * 1024;
    if (file.size > limit) {
      throw new BusinessError(mediaType === 'IMAGE'
        ? 'A imagem deve ter no máximo 5 MB. Envie um arquivo menor.'
        : 'O vídeo deve ter no máximo 50 MB. Envie um arquivo menor.');
    }
    mime = clean(file.type).toLowerCase();
    const allowed = mediaType === 'IMAGE'
      ? ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/bmp', 'image/svg+xml']
      : ['video/mp4', 'video/webm', 'video/ogg', 'video/quicktime', 'video/x-msvideo', 'video/mpeg'];
    if (!allowed.includes(mime)) {
      throw new BusinessError(mediaType === 'IMAGE'
        ? 'Envie uma imagem JPEG, PNG, WebP, GIF, BMP ou SVG.'
        : 'Envie um vídeo MP4, WebM, OGG, MOV, AVI ou MPEG.');
    }
    data = new Uint8Array(await file.arrayBuffer());
  } else if (url && !validUrl(url)) {
    throw new BusinessError('Informe uma URL iniciada por http:// ou https://.');
  }
  const eventDate = parseDate(input.eventDate);
  await query(db, sql`
    UPDATE unit_gallery SET event_id = ${input.eventId ?? null}, title = ${input.title.trim()},
      description = ${clean(input.description)}, event_date = ${eventDate}, media_type = ${mediaType},
      url = ${data ? '' : url || String(current.url ?? '')},
      mime_type = ${data ? mime : url ? '' : String(current.mimeType ?? '')},
      data = ${data ?? (url ? null : current.data)}
    WHERE unit = ${unit} AND id = ${id}
  `);
  return (await list(db, unit, null)).find((entry) => entry.id === id)!;
}

export async function file(db: Database, unit: number, id: number): Promise<{ data: Uint8Array; mimeType: string }> {
  await requireUnit(db, unit);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT data, mime_type FROM unit_gallery WHERE unit = ${unit} AND id = ${id} AND data IS NOT NULL
  `);
  if (!found) throw new NotFoundError('Arquivo de galeria não encontrado.');
  return { data: toBytes(found.data), mimeType: String(found.mime_type ?? 'application/octet-stream') };
}

async function removeImpl(db: Database, unit: number, id: number): Promise<void> {
  await requireUnit(db, unit);
  const changed = await scalar<number>(db, sql`DELETE FROM unit_gallery WHERE unit = ${unit} AND id = ${id} RETURNING id`);
  if (changed == null) throw new NotFoundError('Mídia não encontrada nesta unidade.');
}

function validUrl(value: string): boolean {
  return value.startsWith('https://') || value.startsWith('http://');
}

function parseDate(value: string | undefined): string | null {
  if (value == null || value.trim() === '') return null;
  const text = value.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new BusinessError('Data do evento inválida. Informe uma data no formato AAAA-MM-DD.');
  return text;
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array();
}

export const create = withTransaction(createImpl);
export const update = withTransaction(updateImpl);
export const remove = withTransaction(removeImpl);
