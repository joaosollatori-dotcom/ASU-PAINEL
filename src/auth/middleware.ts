import type { Context, Next } from 'hono';
import { getCookie } from 'hono/cookie';
import { createRemoteJWKSet, jwtVerify } from 'jose';
import type { AppEnv } from '../types';
import { config } from '../env';
import { createDb, sql, type Database } from '../db/client';
import { ensurePedagogicalSchema } from '../db/schema-bootstrap';
import { AccessDeniedError, UnauthorizedError } from '../lib/errors';
import { markDiagnosticStage } from '../lib/telemetry';
import { clean } from '../lib/values';
import { developmentContext, hasPermission, isNetworkAdmin, type AuthContext } from './context';
import * as supabase from './supabase';
import {
  canAccessClass,
  contextFor,
  permissionsFor,
  profileCodesFor,
  requireUnitAccess,
  selectedUnit,
  sha256Hex,
} from './access-service';

const PUBLIC_PATHS = new Set([
  '/api/v1/auth/login',
  '/api/v1/auth/verify',
  '/api/v1/auth/magic',
  '/api/v1/auth/resend',
  '/api/v1/auth/refresh',
  '/api/v1/auth/access-request',
]);

const sessionCache = new Map<string, { valid: boolean; expiresAt: number }>();
const userCache = new Map<string, { user: supabase.SupabaseUser; expiresAt: number }>();

export async function databaseMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  markDiagnosticStage(c, 'database.connect');
  const handle = createDb(c.env.HYPERDRIVE.connectionString);
  if (c.req.query('diag') === '1') {
    try {
      const info = await handle.db.execute(sql`
        SELECT current_database() AS db, current_user AS usr,
          current_setting('search_path') AS path,
          to_regclass('asu.reenrollment_invitations') AS qualified,
          to_regclass('reenrollment_invitations') AS unqualified
      `);
      console.log('DB diag:', JSON.stringify(Array.from(info as unknown as Record<string, unknown>[])[0]));
    } catch (error) {
      const cause = (error as { cause?: { code?: string; message?: string } }).cause;
      console.error('DB diag error:', cause?.code ?? error, cause?.message ?? '');
    }
  }
  c.set('db', handle.db);
  markDiagnosticStage(c, 'database.schema_bootstrap');
  await ensurePedagogicalSchema(handle.db);
  markDiagnosticStage(c, 'database.request');
  c.set(
    'ip',
    clean(c.req.header('CF-Connecting-IP') || c.req.header('X-Forwarded-For')?.split(',')[0] || ''),
  );
  c.set('userAgent', c.req.header('User-Agent') ?? '');
  try {
    await next();
  } finally {
    try {
      c.executionCtx.waitUntil(handle.close());
    } catch {
      await handle.close();
    }
  }
}

function tokenFrom(c: Context<AppEnv>): string | null {
  const header = c.req.header('Authorization');
  if (header && header.startsWith('Bearer ')) return header.slice(7);
  return getCookie(c, 'asu_session') ?? null;
}

let jwks: ReturnType<typeof createRemoteJWKSet> | null = null;

async function userFromToken(token: string, cfg: ReturnType<typeof config>): Promise<supabase.SupabaseUser> {
  const cachedUser = userCache.get(token);
  if (cachedUser && cachedUser.expiresAt > Date.now()) return cachedUser.user;
  if (cfg.jwtSecret) {
    try {
      const { payload } = await jwtVerify(token, new TextEncoder().encode(cfg.jwtSecret));
      if (typeof payload.sub === 'string') {
        const user = { id: payload.sub, email: clean(payload.email), phone: clean(payload.phone) };
        userCache.set(token, { user, expiresAt: Date.now() + 30_000 });
        return user;
      }
    } catch {
      // Token assimétrico ou inválido para HS256; tenta JWKS/HTTP abaixo.
    }
  }
  if (cfg.supabaseUrl) {
    try {
      jwks ??= createRemoteJWKSet(new URL(`${cfg.supabaseUrl}/auth/v1/.well-known/jwks.json`));
      const { payload } = await jwtVerify(token, jwks);
      if (typeof payload.sub === 'string') {
        const user = { id: payload.sub, email: clean(payload.email), phone: clean(payload.phone) };
        userCache.set(token, { user, expiresAt: Date.now() + 30_000 });
        return user;
      }
    } catch {
      // Fallback para a API de usuário do Supabase.
    }
  }
  const user = await supabase.user(cfg, token);
  userCache.set(token, { user, expiresAt: Date.now() + 30_000 });
  if (userCache.size > 1_000) {
    const now = Date.now();
    for (const [key, entry] of userCache) if (entry.expiresAt <= now) userCache.delete(key);
  }
  return user;
}

export async function authMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  markDiagnosticStage(c, 'auth.middleware');
  const path = new URL(c.req.url).pathname;
  if (c.req.method === 'OPTIONS') return next();
  if (!path.startsWith('/api/')) return next();
  if (PUBLIC_PATHS.has(path) || path.startsWith('/api/v1/reenrollment/')) return next();
  const cfg = config(c.env);
  if (!cfg.authEnabled) {
    c.set('auth', developmentContext(getCookie(c, 'asu_dev_email') || undefined));
    c.set('token', null);
    return next();
  }
  const token = tokenFrom(c);
  if (!token) throw new UnauthorizedError('Autenticação necessária.');
  markDiagnosticStage(c, 'auth.resolve_token');
  const user = await userFromToken(token, cfg);
  if (!user.id) throw new UnauthorizedError('Sessão inválida.');
  const tokenHash = await sha256Hex(token);
  const now = Date.now();
  const cachedSession = sessionCache.get(tokenHash);
  let valid: boolean;
  if (cachedSession && cachedSession.expiresAt > now) {
    valid = cachedSession.valid;
  } else {
    markDiagnosticStage(c, 'auth.session_lookup');
    const rows = await c.get('db').execute(sql`
      SELECT (revoked_at IS NOT NULL) revoked, (expires_at < now()) expired
      FROM user_sessions WHERE token_hash = ${tokenHash} ORDER BY created_at DESC LIMIT 1
    `);
    const session = Array.from(rows as unknown as Record<string, unknown>[])[0];
    valid = Boolean(session) && !session.revoked && !session.expired;
    sessionCache.set(tokenHash, { valid, expiresAt: now + 15_000 });
    if (sessionCache.size > 1_000) {
      for (const [key, entry] of sessionCache) if (entry.expiresAt <= now) sessionCache.delete(key);
    }
  }
  if (!valid) throw new UnauthorizedError('Sessão expirada. Faça login novamente.');
  markDiagnosticStage(c, 'auth.context_lookup');
  const context = await contextFor(c.get('db'), user.id, user.email);
  if (!context) throw new AccessDeniedError('Não há acesso configurado para este e-mail. Solicite um convite ou acesso ao administrador.');
  if (!context.dev) {
    markDiagnosticStage(c, 'auth.permissions_lookup');
    await loadNetworkPermissions(c.get('db'), context);
  }
  c.set('auth', context);
  c.set('token', token);
  return next();
}

async function loadNetworkPermissions(db: Database, context: AuthContext): Promise<void> {
  if (isNetworkAdmin(context)) {
    context.permissions = new Set(['*']);
    return;
  }
  const permissions = new Set<string>();
  for (const unit of context.allowedUnits) {
    for (const permission of await permissionsFor(db, context.appUserId, unit)) permissions.add(permission);
  }
  context.permissions = permissions;
}

export async function unitMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  const context = c.get('auth');
  if (!context) throw new UnauthorizedError('Autenticação necessária.');
  const raw = c.req.param('unitId');
  if (raw == null) return next();
  const unit = Number(raw);
  if (!Number.isFinite(unit)) throw new UnauthorizedError('Unidade inválida.');
  await applyUnit(c.get('db'), context, unit);
  return next();
}

export async function accessUnitMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  const context = c.get('auth');
  if (!context) throw new UnauthorizedError('Autenticação necessária.');
  const unit = selectedUnit(c);
  if (unit != null) await applyUnit(c.get('db'), context, unit);
  return next();
}

async function applyUnit(db: Database, context: AuthContext, unit: number): Promise<void> {
  if (!context.allowedUnits.includes(unit)) throw new AccessDeniedError('Você não tem acesso a esta unidade. Selecione uma unidade permitida ou solicite acesso.');
  context.unitId = unit;
  if (context.dev) {
    context.permissions = new Set(['*']);
    context.profileCodes = new Set(['NETWORK_ADMIN']);
    return;
  }
  context.permissions = await permissionsFor(db, context.appUserId, unit);
  context.profileCodes = await profileCodesFor(db, context.appUserId, unit);
}

export function requirePermission(permission: string | null) {
  return async (c: Context<AppEnv>, next: Next): Promise<void> => {
    const context = c.get('auth');
    if (!context) throw new UnauthorizedError('Autenticação necessária.');
    if (permission && !hasPermission(context, permission)) {
      throw new AccessDeniedError('Você não tem permissão para esta ação. Solicite acesso ao administrador da unidade.');
    }
    return next();
  };
}

export async function teacherClassMiddleware(c: Context<AppEnv>, next: Next): Promise<void> {
  const context = c.get('auth');
  if (!context) throw new UnauthorizedError('Autenticação necessária.');
  if (!context.profileCodes.has('TEACHER')) return next();
  if (isNetworkAdmin(context) || context.profileCodes.has('UNIT_DIRECTOR')) {
    return next();
  }
  const raw = c.req.param('classId') ?? c.req.param('schoolClass');
  if (raw == null) return next();
  const classId = Number(raw);
  if (!Number.isFinite(classId)) return next();
  if (context.unitId == null || !(await canAccessClass(c.get('db'), context.appUserId, context.unitId, classId))) {
    throw new AccessDeniedError('Você só pode acessar as turmas em que leciona. Selecione uma dessas turmas.');
  }
  return next();
}

export async function requireUnit(c: Context<AppEnv>, unit: number): Promise<void> {
  await requireUnitAccess(c.get('auth'), unit);
}
