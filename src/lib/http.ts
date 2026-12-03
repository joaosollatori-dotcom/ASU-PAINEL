import type { Context } from 'hono';
import type { AppEnv } from '../types';
import { BusinessError } from './errors';
import { clean } from './values';

export const MAX_FILE_SIZE = 10 * 1024 * 1024;

export function noContent(c: Context<AppEnv>): Response {
  return c.body(null, 204);
}

export function fileResponse(
  c: Context<AppEnv>,
  data: Uint8Array,
  mimeType: string,
  fileName?: string | null,
): Response {
  const headers: Record<string, string> = { 'Content-Type': mimeType || 'application/octet-stream' };
  if (fileName) {
    headers['Content-Disposition'] = `attachment; filename="${encodeURIComponent(fileName)}"`;
  } else {
    headers['Cache-Control'] = 'private, max-age=3600';
  }
  return c.body(new Uint8Array(data), 200, headers);
}

export function safeFileName(value: unknown): string {
  const result = clean(value) || 'documento.bin';
  const replaced = result.replace(/[\\/]/g, '_');
  return replaced.length > 180 ? replaced.slice(replaced.length - 180) : replaced;
}

export function validateFile(file: File | null, max = MAX_FILE_SIZE): File {
  if (!file || file.size === 0) throw new BusinessError('Selecione um arquivo.');
  if (file.size > max) throw new BusinessError(`O arquivo deve possuir no máximo ${Math.floor(max / 1024 / 1024)} MB. Envie um arquivo menor.`);
  return file;
}

export async function fileBytes(file: File | null, max = MAX_FILE_SIZE): Promise<Uint8Array> {
  const valid = validateFile(file, max);
  return new Uint8Array(await valid.arrayBuffer());
}

export function parseId(value: string | undefined, label = 'Registro'): number {
  const id = Number(value);
  if (!Number.isFinite(id) || id <= 0) throw new BusinessError(`Informe um identificador válido para ${label}.`);
  return id;
}
