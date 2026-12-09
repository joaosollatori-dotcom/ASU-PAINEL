import { query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { NotFoundError } from '../lib/errors';
import { fileBytes, safeFileName } from '../lib/http';
import { clean, defaulted } from '../lib/values';
import { requireUnit } from './network';

export interface LessonMaterialFile {
  id: number;
  material: number;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string | null;
}

export interface LessonMaterial {
  id: number;
  unit: number;
  source: string;
  author: string;
  youtubeUrl: string;
  instagramUrl: string;
  siteUrl: string;
  email: string;
  files: LessonMaterialFile[];
  createdAt: string | null;
}

export interface LessonMaterialInput {
  source: string;
  author?: string;
  youtubeUrl?: string;
  instagramUrl?: string;
  siteUrl?: string;
  email?: string;
}

export async function list(db: Database, unit: number, search = ''): Promise<LessonMaterial[]> {
  await requireUnit(db, unit);
  const term = clean(search);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT m.id, m.unit, m.source, m.author, m.youtube_url "youtubeUrl", m.instagram_url "instagramUrl",
           m.site_url "siteUrl", m.email, m.created_at "createdAt",
           COALESCE(json_agg(json_build_object(
             'id', f.id, 'material', f.material, 'fileName', f.file_name, 'mimeType', f.mime_type,
             'sizeBytes', f.size_bytes, 'createdAt', f.created_at
           )) FILTER (WHERE f.id IS NOT NULL), '[]'::json) "files"
    FROM lesson_materials m
    LEFT JOIN lesson_material_files f ON f.material = m.id AND f.unit = m.unit
    WHERE m.unit = ${unit}
      AND (${term}::text = '' OR m.source ILIKE ${`%${term}%`} OR m.author ILIKE ${`%${term}%`})
    GROUP BY m.id
    ORDER BY m.source, m.id
  `);
  return rows.map(toMaterial);
}

function toMaterial(entry: Record<string, unknown>): LessonMaterial {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    source: String(entry.source ?? ''),
    author: String(entry.author ?? ''),
    youtubeUrl: String(entry.youtubeUrl ?? ''),
    instagramUrl: String(entry.instagramUrl ?? ''),
    siteUrl: String(entry.siteUrl ?? ''),
    email: String(entry.email ?? ''),
    files: toFiles(entry.files),
    createdAt: entry.createdAt == null ? null : String(entry.createdAt),
  };
}

function toFiles(value: unknown): LessonMaterialFile[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => {
    const entry = item as Record<string, unknown>;
    return {
      id: Number(entry.id),
      material: Number(entry.material),
      fileName: String(entry.fileName ?? ''),
      mimeType: String(entry.mimeType ?? ''),
      sizeBytes: Number(entry.sizeBytes ?? 0),
      createdAt: entry.createdAt == null ? null : String(entry.createdAt),
    };
  });
}

async function createImpl(
  db: Database,
  unit: number,
  input: LessonMaterialInput,
  files: File[] = [],
  createdBy: string | null = null,
): Promise<LessonMaterial> {
  await requireUnit(db, unit);
  const id = await scalar<number>(db, sql`
    INSERT INTO lesson_materials(unit, source, author, youtube_url, instagram_url, site_url, email, created_by)
    VALUES (${unit}, ${clean(input.source)}, ${clean(input.author)}, ${clean(input.youtubeUrl)},
      ${clean(input.instagramUrl)}, ${clean(input.siteUrl)}, ${clean(input.email)}, ${createdBy})
    RETURNING id
  `);
  const materialId = Number(id);
  for (const file of files) {
    const content = await fileBytes(file);
    await db.execute(sql`
      INSERT INTO lesson_material_files(unit, material, file_name, mime_type, size_bytes, content)
      VALUES (${unit}, ${materialId}, ${safeFileName(file.name)}, ${defaulted(file.type, 'application/octet-stream')},
        ${file.size}, ${content})
    `);
  }
  return (await list(db, unit)).find((entry) => entry.id === materialId)!;
}

export async function materialFile(
  db: Database,
  unit: number,
  materialId: number,
  fileId: number,
): Promise<{ fileName: string; mimeType: string; content: Uint8Array }> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT file_name "fileName", mime_type "mimeType", content
    FROM lesson_material_files
    WHERE unit = ${unit} AND material = ${materialId} AND id = ${fileId}
  `);
  if (!found) throw new NotFoundError('Arquivo do material não encontrado.');
  return {
    fileName: String(found.fileName ?? 'arquivo.bin'),
    mimeType: String(found.mimeType ?? 'application/octet-stream'),
    content: toBytes(found.content),
  };
}

export async function setPlanMaterials(
  db: Database,
  unit: number,
  planId: number,
  materialIds: number[] = [],
): Promise<void> {
  await db.execute(sql`DELETE FROM lesson_plan_materials WHERE unit = ${unit} AND lesson_plan = ${planId}`);
  const ids = [...new Set(materialIds.map(Number).filter((id) => Number.isFinite(id) && id > 0))];
  for (const materialId of ids) {
    await db.execute(sql`
      INSERT INTO lesson_plan_materials(unit, lesson_plan, material)
      SELECT ${unit}, ${planId}, id FROM lesson_materials WHERE unit = ${unit} AND id = ${materialId}
      ON CONFLICT DO NOTHING
    `);
  }
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array();
}

export const create = withTransaction(createImpl);
