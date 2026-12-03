import { BusinessError } from './errors';

export function clean(value: unknown): string {
  return value === null || value === undefined ? '' : String(value).trim();
}

export function blank(value: unknown): boolean {
  return clean(value) === '';
}

export function digits(value: unknown): string {
  return clean(value).replace(/\D/g, '');
}

export function string(value: unknown): string {
  return value === null || value === undefined ? '' : String(value);
}

export function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function intOrNull(value: unknown): number | null {
  const parsed = numberOrNull(value);
  return parsed === null ? null : Math.trunc(parsed);
}

export function defaulted(value: unknown, fallback: string): string {
  const result = clean(value);
  return result === '' ? fallback : result;
}

export function maskEmail(email: unknown): string {
  const value = clean(email);
  if (!value) return '';
  const at = value.indexOf('@');
  if (at <= 1) return '***' + (at >= 0 ? value.slice(at) : '');
  return value.charAt(0) + '***' + value.slice(at);
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function dateOnly(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  return text.length >= 10 ? text.slice(0, 10) : text;
}

export function timestamp(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return value.toISOString();
  return String(value);
}

export function parseDateOrNull(value: unknown, field = 'Data'): string | null {
  if (blank(value)) return null;
  const text = clean(value);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    throw new BusinessError(`${field} inválida: “${text}”. Use o formato AAAA-MM-DD.`);
  }
  return text;
}
