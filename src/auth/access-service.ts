import type { Context } from 'hono';
import { decodeJwt } from 'jose';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import type { AppConfig } from '../env';
import type { AppEnv } from '../types';
import { exists, query, row, scalar, sql, transaction, type Database } from '../db/client';
import { developmentContext, type AuthContext } from './context';
import { hasPermission, isNetworkAdmin } from './context';
import { AccessDeniedError, BusinessError, NotFoundError, UnauthorizedError } from '../lib/errors';
import { markDiagnosticStage } from '../lib/telemetry';
import { requireEducatorAge } from '../services/people';
import {
  blank,
  clean,
  dateOnly,
  defaulted,
  digits,
  maskEmail,
  parseDateOrNull,
  string,
  timestamp,
} from '../lib/values';
import * as supabase from './supabase';

type Row = Record<string, any>;

const PROFILE_BY_ROLE: Record<string, string> = {
  'Administrador da rede': 'NETWORK_ADMIN',
  'Administrador do sistema': 'NETWORK_ADMIN',
  'Diretor escolar': 'UNIT_DIRECTOR',
  Diretor: 'UNIT_DIRECTOR',
  'Vice-diretor': 'UNIT_DIRECTOR',
  'Coordenador pedagógico': 'UNIT_DIRECTOR',
  'Orientador educacional': 'UNIT_DIRECTOR',
  'Psicólogo escolar': 'UNIT_DIRECTOR',
  'Secretário escolar': 'SECRETARY',
  Secretário: 'SECRETARY',
  'Assistente de secretaria': 'SECRETARY',
  'Atendente de matrículas': 'SECRETARY',
  Recepcionista: 'SECRETARY',
  Bibliotecário: 'SECRETARY',
  'Auxiliar de biblioteca': 'SECRETARY',
  'Gestor financeiro': 'SECRETARY',
  Tesoureiro: 'SECRETARY',
  Contador: 'SECRETARY',
  'Gestor de RH': 'SECRETARY',
  'Assistente de RH': 'SECRETARY',
  Almoxarife: 'SECRETARY',
  Comprador: 'SECRETARY',
  'Gestor de operações': 'SECRETARY',
  'Auxiliar de serviços gerais': 'SECRETARY',
  Porteiro: 'SECRETARY',
  Motorista: 'SECRETARY',
  Nutricionista: 'SECRETARY',
  'Auxiliar de cozinha': 'SECRETARY',
  'Inspetor escolar': 'SECRETARY',
  'Auxiliar de transporte': 'SECRETARY',
  Professor: 'TEACHER',
  'Auxiliar de sala': 'TEACHER',
  Aluno: 'STUDENT',
};

const cache = new Map<string, { value: unknown; expiresAt: number }>();
const developmentChallenges = new Map<string, { email: string; expiresAt: number }>();

async function cached<T>(key: string, ttlMs: number, load: () => Promise<T>): Promise<T> {
  const now = Date.now();
  const hit = cache.get(key);
  if (hit && hit.expiresAt > now) return hit.value as T;
  const value = await load();
  cache.set(key, { value, expiresAt: now + Math.max(1_000, ttlMs) });
  if (cache.size > 5_000) {
    for (const [entryKey, entry] of cache) if (entry.expiresAt <= now) cache.delete(entryKey);
  }
  return value;
}

export function invalidateAccessCache(): void {
  cache.clear();
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function randomCode(): string {
  const bytes = crypto.getRandomValues(new Uint32Array(1));
  return String(bytes[0] % 1_000_000).padStart(6, '0');
}

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

interface ContextSnapshot {
  appUserId: number | null;
  identityId: number | null;
  name: string;
  allowedUnits: number[];
  profileCodes: string[];
  networkAdmin: boolean;
}

export async function contextFor(db: Database, userId: string, email: string): Promise<AuthContext | null> {
  const snapshot = await cached(`context:${userId}`, 30_000, () => loadContext(db, userId, email));
  if (!snapshot) return null;
  return {
    userId,
    email,
    appUserId: snapshot.appUserId,
    displayName: snapshot.name || email,
    personIdentityId: snapshot.identityId,
    dev: false,
    networkAdmin: snapshot.networkAdmin,
    unitId: null,
    allowedUnits: snapshot.allowedUnits,
    permissions: new Set(),
    profileCodes: new Set(snapshot.profileCodes),
  };
}

async function loadContext(db: Database, userId: string, email: string): Promise<ContextSnapshot | null> {
  let user = await row<Row>(db, sql`SELECT id, person_identity, display_name, status FROM app_users WHERE user_id = ${userId}::uuid`);
  const accepted = await acceptPendingInvitations(db, userId, email, user);
  if (accepted) user = accepted;
  if (!user) user = await recognize(db, userId, email);
  if (!user) return null;
  if (string(user.status) !== 'ACTIVE') throw new AccessDeniedError('Usuário sem acesso ativo. Solicite ao administrador a ativação do acesso.');
  const appUserId = Number(user.id);
  const identityId = user.person_identity == null ? null : Number(user.person_identity);
  return {
    appUserId,
    identityId,
    name: string(user.display_name),
    allowedUnits: await allowedUnits(db, appUserId),
    profileCodes: [...(await profileCodesFor(db, appUserId, null))],
    networkAdmin: await hasNetworkAdmin(db, appUserId),
  };
}

async function acceptPendingInvitations(
  db: Database,
  userId: string,
  email: string,
  existing: Row | null,
): Promise<Row | null> {
  if (blank(email)) return existing;
  const invitations = await query<Row>(db, sql`
    SELECT i.id, i.person_identity, i.person, i.unit, i.profile, i.valid_from, i.valid_until, i.created_by, i.approved_by,
           pi.full_name, pi.email, pi.phone_digits
    FROM access_invitations i JOIN person_identity pi ON pi.id = i.person_identity
    WHERE lower(pi.email) = lower(${email}) AND i.status IN ('APPROVED','SENT') AND i.expires_at > now()
    ORDER BY i.created_at
  `);
  if (invitations.length === 0) return existing;
  let user = existing;
  if (!user) {
    const first = invitations[0];
    const inserted = await scalar<number>(db, sql`
      INSERT INTO app_users(user_id, person_identity, display_name, status, created_by)
      VALUES (${userId}::uuid, ${first.person_identity}, ${first.full_name}, 'ACTIVE', ${first.created_by}::uuid)
      RETURNING id
    `);
    user = await row<Row>(db, sql`SELECT id, person_identity, display_name, status FROM app_users WHERE id = ${Number(inserted)}`);
  }
  if (!user || string(user.status) !== 'ACTIVE') return user;
  const appUserId = Number(user.id);
  for (const invitation of invitations) {
    const unit = Number(invitation.unit);
    const profile = Number(invitation.profile);
    await db.execute(sql`
      INSERT INTO user_access(user_id, app_user, profile, unit, active, status, valid_from, valid_until, created_by, approved_by, scope)
      VALUES (${userId}::uuid, ${appUserId}, ${profile}, ${unit}, true, 'ACTIVE', ${invitation.valid_from}, ${invitation.valid_until}, ${invitation.created_by}::uuid, ${invitation.approved_by}::uuid, (SELECT CASE code WHEN 'NETWORK_ADMIN' THEN 'NETWORK' WHEN 'TEACHER' THEN 'CLASS' WHEN 'STUDENT' THEN 'OWN' ELSE 'UNIT' END FROM access_profiles WHERE id = ${profile}))
      ON CONFLICT (user_id, profile, unit) DO UPDATE SET active = true, status = 'ACTIVE',
        valid_from = excluded.valid_from, valid_until = excluded.valid_until, updated_at = now()
    `);
    if (invitation.person != null) {
      await db.execute(sql`
        INSERT INTO user_people(app_user, person, unit) VALUES (${appUserId}, ${Number(invitation.person)}, ${unit}) ON CONFLICT DO NOTHING
      `);
    } else {
      await db.execute(sql`
        INSERT INTO user_people(app_user, person, unit)
        SELECT ${appUserId}, p.id, ${unit} FROM people p
        WHERE p.unit = ${unit} AND (lower(coalesce(p.email,'')) = lower(${email})
          OR (coalesce(${string(invitation.phone_digits)},'') <> '' AND regexp_replace(coalesce(p.phone,''),'[^0-9]','','g') = ${string(invitation.phone_digits)}))
        ON CONFLICT DO NOTHING
      `);
    }
    await db.execute(sql`
      UPDATE access_invitations SET status = 'ACCEPTED', accepted_at = now(), app_user = ${appUserId} WHERE id = ${Number(invitation.id)}
    `);
  }
  invalidateAccessCache();
  return user;
}

async function recognize(db: Database, userId: string, email: string): Promise<Row | null> {
  if (blank(email)) return null;
  let identity = await row<Row>(db, sql`
    SELECT id, full_name, email, phone_digits, cpf_digits FROM person_identity WHERE lower(email) = lower(${email})
  `);
  if (!identity) {
    const person = await row<Row>(db, sql`
      SELECT name, email, phone FROM people WHERE lower(coalesce(email,'')) = lower(${email}) ORDER BY id LIMIT 1
    `);
    if (!person) return null;
    const identityId = await upsertIdentity(db, string(person.name), email, null, string(person.phone), null);
    identity = await row<Row>(db, sql`SELECT id, full_name, email, phone_digits, cpf_digits FROM person_identity WHERE id = ${identityId}`);
  }
  if (!identity) return null;
  const identityId = Number(identity.id);
  const phone = string(identity.phone_digits);
  let people = await query<Row>(db, sql`
    SELECT id, unit, name FROM people WHERE lower(coalesce(email,'')) = lower(${email}) ORDER BY unit, id
  `);
  if (people.length === 0 && !blank(phone)) {
    people = await query<Row>(db, sql`
      SELECT id, unit, name FROM people WHERE regexp_replace(coalesce(phone,''),'[^0-9]','','g') = ${phone} ORDER BY unit, id
    `);
  }
  if (people.length === 0) return null;
  const profilesByUnit = new Map<number, Set<string>>();
  for (const person of people) {
    const unit = Number(person.unit);
    const personId = Number(person.id);
    const profiles = profilesByUnit.get(unit) ?? new Set<string>();
    profilesByUnit.set(unit, profiles);
    const roleNames = await query<Row>(db, sql`
      SELECT r.name FROM assignments a JOIN roles r ON r.id = a.role WHERE a.person = ${personId} AND a.unit = ${unit}
    `);
    for (const role of roleNames) {
      const code = PROFILE_BY_ROLE[string(role.name)];
      if (code) profiles.add(code);
    }
    if (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM subjects WHERE teacher = ${personId} AND unit = ${unit})`)) profiles.add('TEACHER');
    if (await exists(db, sql`SELECT EXISTS(SELECT 1 FROM enrollments WHERE student = ${personId} AND unit = ${unit} AND status = 'Ativa')`)) profiles.add('STUDENT');
  }
  for (const [unit, profiles] of [...profilesByUnit]) if (profiles.size === 0) profilesByUnit.delete(unit);
  if (profilesByUnit.size === 0) return null;
  const appUserId = await scalar<number>(db, sql`
    INSERT INTO app_users(user_id, person_identity, display_name, status)
    VALUES (${userId}::uuid, ${identityId}, ${string(identity.full_name)}, 'ACTIVE') RETURNING id
  `);
  for (const [unit, profiles] of profilesByUnit) {
    for (const code of profiles) {
      const profileId = await scalar<number>(db, sql`SELECT id FROM access_profiles WHERE code = ${code} AND active`);
      if (profileId == null) continue;
      await db.execute(sql`
        INSERT INTO user_access(user_id, app_user, profile, unit, active, status, scope)
        VALUES (${userId}::uuid, ${Number(appUserId)}, ${Number(profileId)}, ${unit}, true, 'ACTIVE', (SELECT CASE code WHEN 'NETWORK_ADMIN' THEN 'NETWORK' WHEN 'TEACHER' THEN 'CLASS' WHEN 'STUDENT' THEN 'OWN' ELSE 'UNIT' END FROM access_profiles WHERE id = ${Number(profileId)}))
        ON CONFLICT (user_id, profile, unit) DO NOTHING
      `);
    }
    for (const person of people) {
      if (Number(person.unit) !== unit) continue;
      await db.execute(sql`
        INSERT INTO user_people(app_user, person, unit) VALUES (${Number(appUserId)}, ${Number(person.id)}, ${unit}) ON CONFLICT DO NOTHING
      `);
    }
  }
  await audit(db, {
    actorUserId: userId,
    actorPersonId: identityId,
    action: 'ACCESS_RECOGNIZED',
    entityType: 'app_user',
    entityId: String(appUserId),
    after: { profiles: Object.fromEntries([...profilesByUnit].map(([unit, set]) => [unit, [...set]])) },
  });
  invalidateAccessCache();
  return row<Row>(db, sql`SELECT id, person_identity, display_name, status FROM app_users WHERE id = ${Number(appUserId)}`);
}

export async function permissionsFor(db: Database, appUserId: number | null, unit: number): Promise<Set<string>> {
  if (appUserId == null) return new Set();
  return cached(`permissions:${appUserId}:${unit}`, 60_000, async () => {
    if (await hasNetworkAdmin(db, appUserId)) return new Set(await allPermissions(db));
    const codes = await query<Row>(db, sql`
      SELECT p.code FROM user_access ua
      JOIN profile_permissions pp ON pp.profile = ua.profile
      JOIN permissions p ON p.id = pp.permission
      WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit} AND ua.active AND ua.status = 'ACTIVE'
        AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
        AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
        AND NOT EXISTS (SELECT 1 FROM user_permission_overrides o JOIN permissions op ON op.id = o.permission
          WHERE o.user_access = ua.id AND op.code = p.code AND o.effect = 'DENY')
      UNION
      SELECT p.code FROM user_permission_overrides o
      JOIN permissions p ON p.id = o.permission
      JOIN user_access ua ON ua.id = o.user_access
      WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit} AND ua.active AND ua.status = 'ACTIVE'
        AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
        AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
        AND o.effect = 'GRANT'
    `);
    return new Set(codes.map((entry) => string(entry.code)));
  });
}

export async function allowedUnits(db: Database, appUserId: number | null): Promise<number[]> {
  if (appUserId == null) return [];
  return cached(`units:${appUserId}`, 60_000, async () => {
    if (await hasNetworkAdmin(db, appUserId)) {
      const units = await query<Row>(db, sql`SELECT id FROM units ORDER BY id`);
      return units.map((unit) => Number(unit.id));
    }
    const units = await query<Row>(db, sql`
      SELECT DISTINCT ua.unit FROM user_access ua
      WHERE ua.app_user = ${appUserId} AND ua.active AND ua.status = 'ACTIVE'
        AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
        AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
      ORDER BY ua.unit
    `);
    return units.map((unit) => Number(unit.unit));
  });
}

export async function profileCodesFor(db: Database, appUserId: number | null, unit: number | null): Promise<Set<string>> {
  if (appUserId == null) return new Set();
  return cached(`profile-codes:${appUserId}:${unit ?? 'all'}`, 60_000, async () => {
    const filter = unit == null ? sql`` : sql` AND ua.unit = ${unit}`;
    const rows = await query<Row>(db, sql`
      SELECT DISTINCT ap.code FROM user_access ua JOIN access_profiles ap ON ap.id = ua.profile
      WHERE ua.app_user = ${appUserId} AND ua.active AND ua.status = 'ACTIVE'
        AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
        AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
      ${filter}
    `);
    return new Set(rows.map((entry) => string(entry.code)));
  });
}

export async function profilesFor(db: Database, appUserId: number | null, unit: number): Promise<Row[]> {
  if (appUserId == null) return [];
  return cached(`profile-views:${appUserId}:${unit}`, 60_000, async () =>
    query<Row>(db, sql`
      SELECT DISTINCT ap.id, ap.code, ap.name, ap.scope, ap.rank, ap.description
      FROM user_access ua JOIN access_profiles ap ON ap.id = ua.profile
      WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit} AND ua.active AND ua.status = 'ACTIVE'
        AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
        AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
      ORDER BY ap.rank DESC, ap.name
    `),
  );
}

export async function hasNetworkAdmin(db: Database, appUserId: number | null): Promise<boolean> {
  if (appUserId == null) return false;
  return cached(`network-admin:${appUserId}`, 60_000, async () =>
    exists(db, sql`
      SELECT EXISTS(SELECT 1 FROM user_access ua JOIN access_profiles ap ON ap.id = ua.profile
      WHERE ua.app_user = ${appUserId} AND ua.active AND ua.status = 'ACTIVE' AND ap.code = 'NETWORK_ADMIN'
        AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
        AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
    `),
  );
}

export async function allPermissions(db: Database): Promise<string[]> {
  return cached('all-permissions', 300_000, async () => {
    const rows = await query<Row>(db, sql`SELECT code FROM permissions ORDER BY code`);
    return rows.map((entry) => string(entry.code));
  });
}

export async function canAccessClass(db: Database, appUserId: number | null, unit: number, classId: number): Promise<boolean> {
  if (appUserId == null) return false;
  return exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM subjects s JOIN user_people up ON up.person = s.teacher
    WHERE s.unit = ${unit} AND s.class = ${classId} AND up.app_user = ${appUserId})
  `);
}

export async function requireActiveAccess(context: AuthContext): Promise<void> {
  if (context.allowedUnits.length === 0) throw new AccessDeniedError('Não há acesso ativo para este e-mail. Solicite um convite ou acesso ao administrador.');
}

export async function requireUnitAccess(context: AuthContext, unit: number): Promise<void> {
  if (!Number.isFinite(unit) || unit <= 0) throw new BusinessError('Selecione a unidade.');
  if (!context.allowedUnits.includes(unit)) throw new AccessDeniedError('Você não tem acesso a esta unidade. Selecione uma unidade permitida ou solicite acesso.');
}

export async function requirePermission(context: AuthContext, permission: string): Promise<void> {
  if (!context.dev && !context.networkAdmin && !context.permissions.has('*') && !context.permissions.has(permission)) {
    throw new AccessDeniedError('Você não tem permissão para esta ação. Solicite acesso ao administrador da unidade.');
  }
}

interface AuditInput {
  actorUserId?: string | null;
  actorPersonId?: number | null;
  unit?: number | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  before?: unknown;
  after?: unknown;
  ip?: string | null;
  userAgent?: string;
}

export async function audit(db: Database, input: AuditInput): Promise<void> {
  await db.execute(sql`
    INSERT INTO audit_log(occurred_at, user_id, unit, action, entity_type, entity_id, before_data, after_data,
      actor_user_id, actor_person_id, ip_address, user_agent, request_id)
    VALUES (now(), ${input.actorUserId ?? null}::uuid, ${input.unit ?? null}, ${input.action}, ${input.entityType},
      ${input.entityId ?? null}, ${input.before == null ? null : JSON.stringify(input.before)}::jsonb,
      ${input.after == null ? null : JSON.stringify(input.after)}::jsonb, ${input.actorUserId ?? null}::uuid,
      ${input.actorPersonId ?? null}, ${input.ip && input.ip.trim() ? input.ip.trim() : null}::inet,
      ${input.userAgent ?? ''}, ${crypto.randomUUID()}::uuid)
  `);
}

export async function auditFromContext(
  db: Database,
  context: AuthContext,
  action: string,
  entityType: string,
  entityId: string | null,
  before: unknown,
  after: unknown,
  request: { ip: string | null; userAgent: string },
): Promise<void> {
  await audit(db, {
    actorUserId: context.userId,
    actorPersonId: context.personIdentityId,
    unit: context.unitId,
    action,
    entityType,
    entityId,
    before,
    after,
    ip: request.ip,
    userAgent: request.userAgent,
  });
}

function cookieOptions(config: AppConfig, path: string, maxAge?: number) {
  return {
    httpOnly: true,
    secure: config.cookieSecure || config.cookieSameSite === 'None',
    sameSite: config.cookieSameSite,
    path,
    ...(maxAge === undefined ? {} : { maxAge }),
  } as const;
}

const sessionUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function providerSessionId(accessToken: string): string {
  let id: unknown;
  try { id = decodeJwt(accessToken).session_id; } catch { /* Rejeita a sessão abaixo. */ }
  if (typeof id !== 'string' || !sessionUuid.test(id)) {
    throw new UnauthorizedError('Sessão inválida. Faça login novamente.');
  }
  return id;
}

export async function ownSessions(db: Database, context: AuthContext, token: string | null) {
  if (context.dev || !token) return [];
  const currentHash = await sha256Hex(token);
  return query(db, sql`
    SELECT id, user_agent "userAgent", created_at "createdAt", last_seen_at "lastSeenAt",
      (token_hash = ${currentHash}) "current"
    FROM user_sessions WHERE app_user = ${context.appUserId} AND revoked_at IS NULL AND expires_at > now()
    ORDER BY (token_hash = ${currentHash}) DESC, last_seen_at DESC NULLS LAST, created_at DESC
  `);
}

export async function revokeOwnSession(db: Database, context: AuthContext, token: string | null, id: string): Promise<void> {
  if (context.dev || !token || !sessionUuid.test(id)) throw new NotFoundError('Sessão não encontrada.');
  const currentHash = await sha256Hex(token);
  const revoked = await scalar(db, sql`
    UPDATE user_sessions SET revoked_at = now()
    WHERE id = ${id}::uuid AND app_user = ${context.appUserId} AND token_hash <> ${currentHash} AND revoked_at IS NULL
    RETURNING id
  `);
  if (!revoked) throw new NotFoundError('Sessão não encontrada. Use Sair para encerrar a sessão deste dispositivo.');
}

export async function createSession(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
  session: supabase.SupabaseSession,
  rotating = false,
): Promise<void> {
  const id = providerSessionId(session.accessToken);
  const tokenHash = await sha256Hex(session.accessToken);
  const ip = c.get('ip');
  const userAgent = c.get('userAgent');
  const expiresIn = Math.max(60, session.expiresIn);
  const stored = await scalar(db, sql`
    INSERT INTO user_sessions(id, app_user, token_hash, user_agent, ip_address, expires_at)
    VALUES (${id}::uuid, ${context.appUserId}, ${tokenHash}, ${userAgent},
      ${ip && ip.trim() ? ip.trim() : null}::inet, now() + (${expiresIn} * interval '1 second'))
    ON CONFLICT (id) DO UPDATE SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at, last_seen_at = now()
    WHERE user_sessions.app_user = EXCLUDED.app_user AND user_sessions.revoked_at IS NULL
      AND (${rotating} OR user_sessions.token_hash = EXCLUDED.token_hash)
    RETURNING id
  `);
  if (!stored) throw new UnauthorizedError('Sessão encerrada. Faça login novamente.');
  await db.execute(sql`UPDATE app_users SET last_login_at = now(), updated_at = now() WHERE id = ${context.appUserId}`);
  setCookie(c, 'asu_session', session.accessToken, cookieOptions(config, '/', expiresIn));
  setCookie(
    c,
    'asu_refresh',
    session.refreshToken,
    cookieOptions(config, '/api/v1/auth', Math.max(1, config.sessionHours) * 3600),
  );
}

export function selectedUnit(c: Context<AppEnv>): number | null {
  const header = c.req.header('X-ASU-Unit');
  const value = blank(header) ? getCookie(c, 'asu_unit') : header;
  const parsed = Number(clean(value));
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export interface MeView {
  userId: string;
  name: string;
  email: string;
  hasPhoto: boolean;
  phone: string;
  birth: string;
  classes: { name: string; unitName: string }[];
  units: { id: number; name: string }[];
  selectedUnit: number | null;
  permissions: string[];
  profiles: { id: number; code: string; name: string; scope: string; rank: number; description: string; manageable: boolean }[];
}

export async function me(
  db: Database,
  context: AuthContext,
  selected: number | null,
  chooseDefault = true,
): Promise<MeView> {
  const allUnits = await query<Row>(db, sql`SELECT id, name FROM units ORDER BY id`);
  const units = allUnits
    .filter((unit) => context.allowedUnits.includes(Number(unit.id)))
    .map((unit) => ({ id: Number(unit.id), name: string(unit.name) }));
  let unit = selected ?? context.unitId;
  if (chooseDefault && (unit == null || !context.allowedUnits.includes(unit))) {
    unit = units.length ? units[0].id : null;
  }
  if (unit != null && !context.allowedUnits.includes(unit)) unit = null;
  let permissions: string[] = [];
  let profiles: MeView['profiles'] = [];
  if (unit != null) {
    context.unitId = unit;
    if (context.dev) {
      context.permissions = new Set(['*']);
      context.profileCodes = new Set(['NETWORK_ADMIN']);
      permissions = ['*'];
      profiles = [
        { id: 0, code: 'NETWORK_ADMIN', name: 'Administrador do sistema', scope: 'REDE', rank: 100, description: 'Desenvolvimento', manageable: false },
      ];
    } else {
      context.permissions = await permissionsFor(db, context.appUserId, unit);
      context.profileCodes = await profileCodesFor(db, context.appUserId, unit);
      permissions = [...context.permissions].sort();
      const rows = await profilesFor(db, context.appUserId, unit);
      profiles = rows.map((profile) => ({
        id: Number(profile.id),
        code: string(profile.code),
        name: string(profile.name),
        scope: string(profile.scope),
        rank: Number(profile.rank),
        description: string(profile.description),
        manageable: false,
      }));
    }
  }
  const hasPhoto =
    context.appUserId != null && context.appUserId > 0
      ? await exists(db, sql`SELECT EXISTS(SELECT 1 FROM app_users WHERE id = ${context.appUserId} AND photo IS NOT NULL)`)
      : false;
  const personal = context.personIdentityId == null ? null : await row<Row>(db, sql`
    SELECT coalesce(phone_digits, '') phone, coalesce(birth_date::text, '') birth
    FROM person_identity WHERE id = ${context.personIdentityId}
  `);
  const classes = context.appUserId == null || context.appUserId <= 0 || context.allowedUnits.length === 0 ? [] : (await query<Row>(db, sql`
    SELECT DISTINCT c.name, u.name "unitName"
    FROM user_people up
    JOIN subjects s ON s.teacher = up.person AND s.unit = up.unit
    JOIN classes c ON c.id = s.class AND c.unit = s.unit
    JOIN units u ON u.id = up.unit
    WHERE up.app_user = ${context.appUserId} AND up.unit IN (${sql.join(context.allowedUnits.map((unitId) => sql`${unitId}`), sql`, `)})
    ORDER BY u.name, c.name
  `)).map((entry) => ({ name: string(entry.name), unitName: string(entry.unitName) }));
  return {
    userId: context.userId,
    name: context.displayName,
    email: context.email,
    hasPhoto,
    phone: string(personal?.phone),
    birth: string(personal?.birth).slice(0, 10),
    classes,
    units,
    selectedUnit: unit,
    permissions,
    profiles,
  };
}

export async function login(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  emailInput: string,
  password: string,
): Promise<MeView | Record<string, unknown>> {
  const email = emailInput.trim().toLowerCase();
  if (!config.authEnabled) {
    const challengeId = crypto.randomUUID();
    const issuedAt = new Date();
    const expiresAt = new Date(issuedAt.getTime() + config.otpExpiryMinutes * 60_000);
    developmentChallenges.set(challengeId, { email, expiresAt: expiresAt.getTime() });
    return {
      challengeId,
      email: maskEmail(email),
      message: 'Código de desenvolvimento aceito.',
      issuedAt: issuedAt.toISOString(),
      expiresAt: expiresAt.toISOString(),
    };
  }
  markDiagnosticStage(c, 'auth.login.supabase');
  const session = await supabase.login(config, email, password);
  markDiagnosticStage(c, 'auth.login.context_lookup');
  const context = await contextFor(db, session.userId, email);
  if (!context) throw new AccessDeniedError('Não há acesso configurado para este e-mail. Solicite um convite ou acesso ao administrador.');
  markDiagnosticStage(c, 'auth.login.access_check');
  await requireActiveAccess(context);
  if (!config.emailVerificationEnabled) {
    markDiagnosticStage(c, 'auth.login.persist_session');
    await createSession(c, db, config, context, session);
    markDiagnosticStage(c, 'auth.login.audit');
    await auditFromContext(db, context, 'LOGIN_SUCCESS', 'auth', maskEmail(email), null, null, {
      ip: c.get('ip'),
      userAgent: c.get('userAgent'),
    });
    markDiagnosticStage(c, 'auth.login.build_response');
    return me(db, context, null);
  }
  markDiagnosticStage(c, 'auth.login.send_otp');
  await supabase.sendOtp(config, email);
  const challengeId = crypto.randomUUID();
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + config.otpExpiryMinutes * 60_000);
  markDiagnosticStage(c, 'auth.login.save_challenge');
  await db.execute(sql`
    INSERT INTO login_challenges(id, email, app_user, expires_at)
    VALUES (${challengeId}::uuid, ${email}, ${context.appUserId}, ${expiresAt.toISOString()})
  `);
  markDiagnosticStage(c, 'auth.login.audit_challenge');
  await auditFromContext(db, context, 'LOGIN_CHALLENGE', 'auth', maskEmail(email), null, null, {
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  return {
    challengeId,
    email: maskEmail(email),
    message: 'Código de verificação enviado para o e-mail cadastrado.',
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function verify(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  challengeId: string,
  code: string,
): Promise<MeView> {
  if (!config.authEnabled) {
    const challenge = developmentChallenges.get(challengeId);
    developmentChallenges.delete(challengeId);
    if (!challenge || challenge.expiresAt <= Date.now() || !code.trim()) {
      throw new UnauthorizedError('Código inválido ou desafio expirado. Solicite um novo código.');
    }
    const context = developmentContext(challenge.email);
    setCookie(c, 'asu_dev_email', challenge.email, cookieOptions(config, '/', 30 * 24 * 3600));
    return me(db, context, null);
  }
  let id: string;
  try {
    id = challengeId;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)) throw new Error('invalid');
  } catch {
    throw new UnauthorizedError('Desafio de login inválido.');
  }
  const challenge = await row<Row>(db, sql`
    SELECT id, email, app_user, attempts, (consumed_at IS NOT NULL) consumed, (expires_at < now()) expired
    FROM login_challenges WHERE id = ${id}::uuid
  `);
  if (!challenge || challenge.consumed || challenge.expired || Number(challenge.attempts) >= 5) {
    throw new UnauthorizedError('Código inválido ou expirado. Solicite um novo código.');
  }
  const email = string(challenge.email);
  let session: supabase.SupabaseSession;
  try {
    session = await supabase.verifyOtp(config, email, code.trim());
  } catch (error) {
    await db.execute(sql`UPDATE login_challenges SET attempts = attempts + 1 WHERE id = ${id}::uuid`);
    await audit(db, {
      action: 'LOGIN_CODE_FAILED',
      entityType: 'auth',
      entityId: maskEmail(email),
      ip: c.get('ip'),
      userAgent: c.get('userAgent'),
    });
    throw error;
  }
  await db.execute(sql`UPDATE login_challenges SET consumed_at = now() WHERE id = ${id}::uuid`);
  const context = await contextFor(db, session.userId, email);
  if (!context) throw new AccessDeniedError('Não há acesso configurado para este e-mail. Solicite um convite ou acesso ao administrador.');
  await requireActiveAccess(context);
  await createSession(c, db, config, context, session);
  await auditFromContext(db, context, 'LOGIN_SUCCESS', 'auth', maskEmail(email), null, null, {
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  return me(db, context, null, false);
}

export async function magic(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  accessToken: string,
  refreshToken: string,
  expiresIn: number | null,
): Promise<MeView> {
  const user = await supabase.user(config, accessToken);
  if (!user.id) throw new UnauthorizedError('Link de acesso inválido. Solicite um novo link ou entre com código.');
  const context = await contextFor(db, user.id, user.email);
  if (!context) throw new AccessDeniedError('Não há acesso configurado para este e-mail. Solicite um convite ou acesso ao administrador.');
  await requireActiveAccess(context);
  const tokenHash = await sha256Hex(accessToken);
  const legacy = await row<Row>(db, sql`SELECT id, revoked_at FROM user_sessions WHERE token_hash = ${tokenHash}`);
  if (legacy?.revoked_at || (legacy && legacy.id !== providerSessionId(accessToken))) {
    throw new UnauthorizedError('Sessão já utilizada. Solicite um novo link de acesso.');
  }
  const expires = expiresIn == null ? 3600 : Math.max(60, expiresIn);
  await createSession(c, db, config, context, {
    accessToken,
    refreshToken,
    expiresIn: expires,
    userId: user.id,
    email: user.email,
  });
  await auditFromContext(db, context, 'LOGIN_SUCCESS', 'auth', maskEmail(user.email), null, null, {
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  return me(db, context, null);
}

export async function resend(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  challengeId: string,
): Promise<Record<string, unknown>> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(challengeId)) {
    throw new UnauthorizedError('Código expirado. Solicite um novo código.');
  }
  const challenge = await row<Row>(db, sql`
    SELECT email, (consumed_at IS NOT NULL) consumed, (expires_at < now()) expired
    FROM login_challenges WHERE id = ${challengeId}::uuid
  `);
  if (!challenge || challenge.consumed || challenge.expired) {
    throw new UnauthorizedError('Código expirado. Solicite um novo código.');
  }
  const email = string(challenge.email);
  await supabase.sendOtp(config, email);
  const issuedAt = new Date();
  const expiresAt = new Date(issuedAt.getTime() + config.otpExpiryMinutes * 60_000);
  await db.execute(sql`
    UPDATE login_challenges SET expires_at = ${expiresAt.toISOString()}, attempts = 0 WHERE id = ${challengeId}::uuid
  `);
  await audit(db, {
    action: 'LOGIN_CODE_RESENT',
    entityType: 'auth',
    entityId: maskEmail(email),
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  return {
    challengeId,
    email: maskEmail(email),
    message: 'Novo código enviado.',
    issuedAt: issuedAt.toISOString(),
    expiresAt: expiresAt.toISOString(),
  };
}

export async function refreshSession(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
): Promise<MeView> {
  const refreshToken = getCookie(c, 'asu_refresh');
  if (blank(refreshToken)) throw new UnauthorizedError('Sessão expirada. Faça login novamente.');
  const session = await supabase.refresh(config, refreshToken!);
  const context = await contextFor(db, session.userId, session.email);
  if (!context) throw new AccessDeniedError('Não há acesso configurado para este e-mail. Solicite um convite ou acesso ao administrador.');
  await requireActiveAccess(context);
  const id = providerSessionId(session.accessToken);
  const current = await row<Row>(db, sql`
    SELECT revoked_at FROM user_sessions WHERE id = ${id}::uuid AND app_user = ${context.appUserId}
  `);
  if (!current) {
    const oldToken = getCookie(c, 'asu_session');
    if (!oldToken || providerSessionId(oldToken) !== id) {
      throw new UnauthorizedError('Sessão expirada. Faça login novamente.');
    }
    const adopted = await scalar(db, sql`
      UPDATE user_sessions SET id = ${id}::uuid
      WHERE app_user = ${context.appUserId} AND token_hash = ${await sha256Hex(oldToken)} AND revoked_at IS NULL
      RETURNING id
    `);
    if (!adopted) throw new UnauthorizedError('Sessão encerrada. Faça login novamente.');
  } else if (current.revoked_at) {
    throw new UnauthorizedError('Sessão encerrada. Faça login novamente.');
  }
  await createSession(c, db, config, context, session, true);
  return me(db, context, selectedUnit(c));
}

export async function logout(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
): Promise<{ message: string }> {
  if (!config.authEnabled) {
    deleteCookie(c, 'asu_dev_email', { path: '/' });
    deleteCookie(c, 'asu_unit', { path: '/' });
    return { message: 'Sessão de desenvolvimento encerrada.' };
  }
  const token = c.get('token') ?? getCookie(c, 'asu_session');
  if (!blank(token)) {
    await db.execute(sql`UPDATE user_sessions SET revoked_at = now() WHERE token_hash = ${await sha256Hex(token!)}`);
  }
  await supabase.logout(config, token ?? null);
  deleteCookie(c, 'asu_session', { path: '/' });
  deleteCookie(c, 'asu_refresh', { path: '/api/v1/auth' });
  deleteCookie(c, 'asu_unit', { path: '/' });
  await auditFromContext(db, context, 'LOGOUT', 'auth', maskEmail(context.email), null, null, {
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  invalidateAccessCache();
  return { message: 'Sessão encerrada.' };
}

export async function selectUnit(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
  unit: number,
): Promise<MeView> {
  await requireUnitAccess(context, unit);
  setCookie(c, 'asu_unit', String(unit), cookieOptions(config, '/', 30 * 24 * 3600));
  return me(db, context, unit);
}

export async function requestAccess(
  c: Context<AppEnv>,
  db: Database,
  fullName: string,
  cpf: string,
  email: string,
  phone: string,
  birthDate: string | null,
  unit: number,
  message: string,
): Promise<{ message: string }> {
  if (unit <= 0) throw new BusinessError('Informe nome e unidade.');
  if (!(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM units WHERE id = ${unit})`))) {
    throw new NotFoundError('Unidade não encontrada.');
  }
  await db.execute(sql`
    INSERT INTO access_requests(full_name, cpf_digits, email, phone_digits, birth_date, unit, message)
    VALUES (${fullName.trim()}, ${digits(cpf)}, ${clean(email)}, ${digits(phone)}, ${birthDate}, ${unit}, ${clean(message)})
  `);
  await audit(db, {
    unit,
    action: 'ACCESS_REQUESTED',
    entityType: 'access_request',
    entityId: maskEmail(email),
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  return { message: 'Solicitação enviada. A direção da unidade fará a análise.' };
}

export async function updateProfile(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  input: { name: string; phone: string; birth: string | null },
): Promise<MeView> {
  const name = input.name.trim();
  if (name.length > 120) throw new BusinessError('O nome deve ter no máximo 120 caracteres. Reduza o texto e tente novamente.');
  if (input.phone.replace(/\D/g, '').length > 20) throw new BusinessError('O telefone deve ter no máximo 20 números. Corrija o telefone e tente novamente.');
  await transaction(db, async (tx) => {
    await tx.execute(sql`UPDATE app_users SET display_name = ${name}, updated_at = now() WHERE id = ${context.appUserId}`);
    if (context.personIdentityId != null) {
      await tx.execute(sql`UPDATE person_identity SET full_name = ${name}, phone_digits = ${digits(input.phone)}, birth_date = ${input.birth}, updated_at = now() WHERE id = ${context.personIdentityId}`);
    }
    if (context.appUserId != null && context.appUserId > 0) {
      await tx.execute(sql`UPDATE people p SET name = ${name}, phone = ${clean(input.phone)}, birth = ${input.birth}
        FROM user_people up WHERE up.person = p.id AND up.unit = p.unit AND up.app_user = ${context.appUserId}`);
    }
  });
  invalidateAccessCache();
  await auditFromContext(db, context, 'PROFILE_UPDATED', 'app_user', String(context.appUserId), null, { name, phone: input.phone, birth: input.birth }, {
    ip: c.get('ip'),
    userAgent: c.get('userAgent'),
  });
  const refreshed = await contextFor(db, context.userId, context.email);
  return me(db, refreshed ?? context, context.unitId);
}

export async function saveOwnPhoto(
  db: Database,
  context: AuthContext,
  file: File | null,
): Promise<{ message: string }> {
  const photo = await readPhoto(file);
  const changed = await scalar<number>(db, sql`
    UPDATE app_users SET photo = ${photo.data}, photo_mime = ${photo.mimeType}, photo_updated_at = now(), updated_at = now()
    WHERE id = ${context.appUserId} RETURNING id
  `);
  if (changed == null) throw new NotFoundError('Usuário não encontrado.');
  invalidateAccessCache();
  return { message: 'Foto do perfil atualizada.' };
}

export async function ownPhoto(db: Database, context: AuthContext): Promise<{ data: Uint8Array; mimeType: string }> {
  const photo = await row<Row>(db, sql`
    SELECT photo AS data, photo_mime AS mime_type FROM app_users WHERE id = ${context.appUserId} AND photo IS NOT NULL
  `);
  if (!photo) throw new NotFoundError('Este usuário ainda não possui foto. Envie uma imagem no perfil.');
  return { data: toBytes(photo.data), mimeType: string(photo.mime_type) || 'application/octet-stream' };
}

export async function removeOwnPhoto(db: Database, context: AuthContext): Promise<{ message: string }> {
  await db.execute(sql`
    UPDATE app_users SET photo = NULL, photo_mime = '', photo_updated_at = now(), updated_at = now() WHERE id = ${context.appUserId}
  `);
  invalidateAccessCache();
  return { message: 'Foto do perfil removida.' };
}

export function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (typeof value === 'string') return new TextEncoder().encode(value);
  return new Uint8Array();
}

async function readPhoto(file: File | null): Promise<{ data: Uint8Array; mimeType: string }> {
  if (!file || file.size === 0) throw new BusinessError('Selecione uma imagem.');
  if (file.size > 2 * 1024 * 1024) throw new BusinessError('A foto deve ter no máximo 2 MB. Envie uma imagem menor.');
  const mime = clean(file.type).toLowerCase();
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(mime)) {
    throw new BusinessError('Envie uma imagem JPEG, PNG ou WebP.');
  }
  return { data: new Uint8Array(await file.arrayBuffer()), mimeType: mime };
}

export async function users(db: Database, context: AuthContext): Promise<Row[]> {
  await requirePermission(context, 'users.read');
  let rows = await query<Row>(db, sql`
    SELECT au.id app_user, au.user_id, au.status, au.last_login_at, (au.photo IS NOT NULL) has_photo,
           coalesce(pi.full_name, au.display_name, '') name, coalesce(pi.email, '') email,
           ua.id access_id, ua.unit, u.name unit_name, ua.profile, ap.name profile_name, ua.active,
           ua.valid_from, ua.valid_until
    FROM app_users au
    LEFT JOIN person_identity pi ON pi.id = au.person_identity
    LEFT JOIN user_access ua ON ua.app_user = au.id
    LEFT JOIN units u ON u.id = ua.unit
    LEFT JOIN access_profiles ap ON ap.id = ua.profile
    ORDER BY name, u.name
  `);
  if (!isNetworkAdmin(context)) rows = rows.filter((entry) => inSelectedUnit(context, entry));
  return rows.map(userAccessView);
}

function inSelectedUnit(context: AuthContext, entry: Row): boolean {
  return entry.unit != null && context.unitId != null && Number(entry.unit) === context.unitId;
}

export async function profiles(db: Database, context: AuthContext): Promise<Row[]> {
  const rows = await query<Row>(db, sql`
    SELECT id, code, name, scope, rank, description FROM access_profiles
    WHERE active AND code IN ('NETWORK_ADMIN', 'UNIT_DIRECTOR', 'SECRETARY', 'TEACHER', 'STUDENT')
    ORDER BY rank DESC, name
  `);
  const result: Row[] = [];
  for (const profile of rows) {
    result.push({
      id: Number(profile.id),
      code: string(profile.code),
      name: string(profile.name),
      scope: string(profile.scope),
      rank: Number(profile.rank),
      description: string(profile.description),
      manageable: await canManageProfile(db, context, Number(profile.id)),
    });
  }
  return result;
}

export async function profilePermissions(db: Database, profileId: number): Promise<string[]> {
  return cached(`profile-permissions:${profileId}`, 300_000, async () => {
    const rows = await query<Row>(db, sql`
      SELECT p.code FROM profile_permissions pp JOIN permissions p ON p.id = pp.permission
      WHERE pp.profile = ${profileId} ORDER BY p.code
    `);
    return rows.map((entry) => string(entry.code));
  });
}

export async function updateProfilePermissions(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  profileId: number,
  permissionCodes: string[],
): Promise<string[]> {
  await requirePermission(context, 'users.permissions');
  if (!isNetworkAdmin(context)) throw new AccessDeniedError('Solicite ao administrador da rede a edição das permissões por perfil.');

  const profile = await row<Row>(db, sql`
    SELECT id, code, name FROM access_profiles
    WHERE id = ${profileId} AND active
      AND code IN ('NETWORK_ADMIN', 'UNIT_DIRECTOR', 'SECRETARY', 'TEACHER', 'STUDENT')
  `);
  if (!profile) throw new NotFoundError('Perfil de acesso não encontrado. Atualize a página e selecione um perfil disponível.');
  if (string(profile.code) === 'NETWORK_ADMIN') {
    throw new BusinessError('O Administrador da rede mantém acesso irrestrito. Escolha outro perfil para editar suas permissões.');
  }

  const uniqueCodes = [...new Set(permissionCodes)];
  const permissionRows = uniqueCodes.length
    ? await query<Row>(db, sql`SELECT id, code FROM permissions WHERE code = ANY(${uniqueCodes}::text[]) ORDER BY code`)
    : [];
  if (permissionRows.length !== uniqueCodes.length) {
    throw new BusinessError('Escolha apenas permissões existentes no catálogo.');
  }

  const before = await profilePermissions(db, profileId);
  const after = permissionRows.map((permission) => string(permission.code));
  await transaction(db, async (tx) => {
    await tx.execute(sql`DELETE FROM profile_permissions WHERE profile = ${profileId}`);
    for (const permission of permissionRows) {
      await tx.execute(sql`
        INSERT INTO profile_permissions(profile, permission)
        VALUES (${profileId}, ${Number(permission.id)})
      `);
    }
    await auditFromContext(tx, context, 'PROFILE_PERMISSIONS_UPDATED', 'access_profile', String(profileId),
      { permissions: before }, { permissions: after }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  });
  invalidateAccessCache();
  return profilePermissions(db, profileId);
}

export async function permissionCatalog(db: Database): Promise<Row[]> {
  return cached('permission-catalog', 300_000, async () => {
    const rows = await query<Row>(db, sql`SELECT code, module_key module, description FROM permissions ORDER BY module_key, code`);
    return rows.map((entry) => ({ code: string(entry.code), module: string(entry.module), description: string(entry.description) }));
  });
}

export async function invitations(db: Database, context: AuthContext): Promise<Row[]> {
  await requirePermission(context, 'users.read');
  let rows = await query<Row>(db, sql`
    SELECT i.id, i.person, coalesce(pi.email, '') email, coalesce(pi.full_name, '') person_name,
           i.unit, u.name unit_name, i.profile, ap.name profile_name, i.status,
           i.expires_at, i.valid_from, i.valid_until, i.created_at, i.created_by, i.approved_by
    FROM access_invitations i
    JOIN units u ON u.id = i.unit
    JOIN access_profiles ap ON ap.id = i.profile
    LEFT JOIN person_identity pi ON pi.id = i.person_identity
    ORDER BY i.created_at DESC
  `);
  if (!isNetworkAdmin(context)) rows = rows.filter((entry) => inSelectedUnit(context, entry));
  return rows.map((entry) => invitationView(entry, null, null));
}

export async function createInvitation(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
  input: any,
): Promise<Row> {
  await requirePermission(context, 'users.invite');
  if (!input || input.personId == null) throw new BusinessError('Selecione a pessoa.');
  await requireUnitAccess(context, Number(input.unit));
  const person = await personRow(db, Number(input.unit), Number(input.personId));
  if (!person) throw new NotFoundError('Pessoa não encontrada nesta unidade.');
  const profile = await row<Row>(db, sql`SELECT id, code, name, rank FROM access_profiles WHERE id = ${Number(input.profileId)} AND active`);
  if (!profile) throw new BusinessError('Perfil inválido. Selecione um dos perfis de acesso disponíveis.');
  if (!(await canManageProfileInUnit(db, context, Number(input.unit), Number(input.profileId)))) {
    throw new AccessDeniedError('Você não pode conceder este perfil. Escolha um perfil permitido para sua unidade.');
  }
  const email = firstNonBlank(input.email, person.email);
  if (blank(email)) throw new BusinessError('Informe o e-mail de acesso.');
  const identityId = await upsertIdentity(db, string(person.name), email, null, string(person.phone), parseDateOrNull(person.birth));
  const approval = await requiresApprovalInUnit(db, context, Number(input.unit), Number(input.profileId));
  const status = approval ? 'PENDING_APPROVAL' : 'APPROVED';
  const created = await createInvitationRow(
    db,
    config,
    context,
    identityId,
    Number(input.personId),
    Number(input.unit),
    Number(input.profileId),
    status,
    context.userId,
    input.validFrom ?? null,
    input.validUntil ?? null,
  );
  const link = approval ? null : await trySendInvite(db, config, created.id, email);
  await auditFromContext(db, context, 'INVITATION_CREATED', 'access_invitation', String(created.id), null, {
    email: maskEmail(email),
    profile: Number(input.profileId),
    status,
  }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  return invitationView((await invitationById(db, created.id))!, created.code, link);
}

export async function updateInvitation(
  c: Context<AppEnv>, db: Database, config: AppConfig, context: AuthContext, id: number, input: any,
): Promise<Row> {
  await requirePermission(context, 'users.invite');
  const current = await invitationById(db, id);
  if (!current) throw new NotFoundError('Convite não encontrado.');
  const unit = Number(current.unit);
  await requireUnitAccess(context, unit);
  if (['ACCEPTED', 'CANCELLED', 'EXPIRED'].includes(string(current.status))) throw new BusinessError('Este convite não pode mais ser editado.');
  if (Number(input.unit) !== unit) throw new BusinessError('O convite deve permanecer na unidade atual.');
  const person = await personRow(db, unit, Number(input.personId));
  if (!person) throw new NotFoundError('Pessoa não encontrada nesta unidade.');
  const profileId = Number(input.profileId);
  const profile = await row<Row>(db, sql`SELECT id FROM access_profiles WHERE id = ${profileId} AND active`);
  if (!profile) throw new BusinessError('Perfil inválido. Selecione um dos perfis de acesso disponíveis.');
  if (!(await canManageProfileInUnit(db, context, unit, profileId))) throw new AccessDeniedError('Você não pode conceder este perfil. Escolha um perfil permitido para sua unidade.');
  const email = firstNonBlank(input.email, person.email);
  if (blank(email)) throw new BusinessError('Informe o e-mail de acesso.');
  const identityId = await upsertIdentity(db, string(person.name), email, null, string(person.phone), parseDateOrNull(person.birth));
  const approval = await requiresApprovalInUnit(db, context, unit, profileId);
  const status = approval ? 'PENDING_APPROVAL' : 'APPROVED';
  const code = randomCode();
  const token = randomToken();
  await db.execute(sql`
    UPDATE access_invitations SET person_identity = ${identityId}, person = ${Number(input.personId)}, profile = ${profileId},
      valid_from = ${input.validFrom ?? null}, valid_until = ${input.validUntil ?? null},
      status = ${status}, approved_by = ${approval ? null : context.userId}::uuid,
      token_hash = ${await sha256Hex(token)}, code_hash = ${await sha256Hex(code)},
      expires_at = now() + (${config.inviteExpiryDays} * interval '1 day')
    WHERE id = ${id}
  `);
  const link = approval ? null : await trySendInvite(db, config, id, email);
  await auditFromContext(db, context, 'INVITATION_UPDATED', 'access_invitation', String(id),
    { email: maskEmail(string(current.email)), profile: Number(current.profile), status: string(current.status) },
    { email: maskEmail(email), profile: profileId, status }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return invitationView((await invitationById(db, id))!, code, link);
}

export async function approveInvitation(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
  id: number,
): Promise<Row> {
  await requirePermission(context, 'users.approve');
  const invitation = await invitationById(db, id);
  if (!invitation) throw new NotFoundError('Convite não encontrado.');
  const unit = Number(invitation.unit);
  await requireUnitAccess(context, unit);
  const profile = Number(invitation.profile);
  if (!(await canManageProfileInUnit(db, context, unit, profile))) throw new AccessDeniedError('Você não pode aprovar este perfil. Escolha um perfil permitido para sua unidade.');
  if (string(invitation.status) !== 'PENDING_APPROVAL') return invitationView(invitation, null, null);
  const code = randomCode();
  await db.execute(sql`
    UPDATE access_invitations SET status = 'APPROVED', approved_by = ${context.userId}::uuid, code_hash = ${await sha256Hex(code)} WHERE id = ${id}
  `);
  const link = await trySendInvite(db, config, id, await emailForInvitation(db, id));
  await auditFromContext(db, context, 'INVITATION_APPROVED', 'access_invitation', String(id), { status: 'PENDING_APPROVAL' }, { status: 'APPROVED' }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return invitationView((await invitationById(db, id))!, code, link);
}

export async function resendInvitation(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
  id: number,
): Promise<Row> {
  await requirePermission(context, 'users.invite');
  const invitation = await invitationById(db, id);
  if (!invitation) throw new NotFoundError('Convite não encontrado.');
  await requireUnitAccess(context, Number(invitation.unit));
  const status = string(invitation.status);
  if (status === 'PENDING_APPROVAL') throw new BusinessError('O convite ainda aguarda aprovação. Aguarde a análise antes de reenviar.');
  if (status === 'CANCELLED' || status === 'ACCEPTED') throw new BusinessError('Este convite não pode ser reenviado. Crie um novo convite para a pessoa.');
  const email = await emailForInvitation(db, id);
  if (blank(email)) throw new BusinessError('O convite não possui e-mail. Cadastre um e-mail antes de reenviar.');
  const code = randomCode();
  await db.execute(sql`
    UPDATE access_invitations SET status = 'APPROVED', code_hash = ${await sha256Hex(code)},
      expires_at = now() + (${config.inviteExpiryDays} * interval '1 day') WHERE id = ${id}
  `);
  const link = await trySendInvite(db, config, id, email);
  await auditFromContext(db, context, 'INVITATION_RESENT', 'access_invitation', String(id), null, { email: maskEmail(email) }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  return invitationView((await invitationById(db, id))!, code, link);
}

export async function cancelInvitation(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  id: number,
): Promise<Row> {
  await requirePermission(context, 'users.invite');
  const invitation = await invitationById(db, id);
  if (!invitation) throw new NotFoundError('Convite não encontrado.');
  await requireUnitAccess(context, Number(invitation.unit));
  await db.execute(sql`UPDATE access_invitations SET status = 'CANCELLED' WHERE id = ${id}`);
  await auditFromContext(db, context, 'INVITATION_CANCELLED', 'access_invitation', String(id), { status: string(invitation.status) }, { status: 'CANCELLED' }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return invitationView((await invitationById(db, id))!, null, null);
}

export async function accessRequests(db: Database, context: AuthContext): Promise<Row[]> {
  await requirePermission(context, 'users.read');
  let rows = await query<Row>(db, sql`
    SELECT ar.*, u.name unit_name, ap.name requested_profile_name
    FROM access_requests ar JOIN units u ON u.id = ar.unit
    LEFT JOIN access_profiles ap ON ap.id = ar.requested_profile
    ORDER BY ar.created_at DESC
  `);
  if (!isNetworkAdmin(context)) rows = rows.filter((entry) => inSelectedUnit(context, entry));
  return rows.map(requestView);
}

export async function approveAccessRequest(
  c: Context<AppEnv>,
  db: Database,
  config: AppConfig,
  context: AuthContext,
  id: number,
  input: any,
): Promise<{ request: Row; invitation: Row }> {
  await requirePermission(context, 'users.approve');
  const accessRequest = await row<Row>(db, sql`SELECT * FROM access_requests WHERE id = ${id}`);
  if (!accessRequest) throw new NotFoundError('Solicitação não encontrada.');
  if (string(accessRequest.status) !== 'PENDING') throw new BusinessError('Esta solicitação já foi analisada. Atualize a página para ver a situação atual.');
  const unit = Number(accessRequest.unit);
  await requireUnitAccess(context, unit);
  let profileId = input?.profileId ?? null;
  if (profileId == null && accessRequest.requested_profile != null) profileId = Number(accessRequest.requested_profile);
  if (profileId == null) throw new BusinessError('Selecione o perfil de acesso.');
  if (!(await canManageProfileInUnit(db, context, unit, Number(profileId)))) throw new AccessDeniedError('Você não pode conceder este perfil. Escolha um perfil permitido para sua unidade.');
  const email = string(accessRequest.email);
  if (blank(email)) throw new BusinessError('A solicitação não possui e-mail. Peça à pessoa para atualizar o cadastro ou informe um e-mail.');
  let personId: number;
  if (input?.personId != null) {
    const person = await personRow(db, unit, Number(input.personId));
    if (!person) throw new NotFoundError('Pessoa não encontrada nesta unidade.');
    personId = Number(person.id);
  } else {
    personId = await findOrCreatePerson(db, unit, string(accessRequest.full_name), email, string(accessRequest.phone_digits), string(accessRequest.birth_date), Number(profileId));
  }
  const identityId = await upsertIdentity(db, string(accessRequest.full_name), email, string(accessRequest.cpf_digits), string(accessRequest.phone_digits), parseDateOrNull(accessRequest.birth_date));
  const created = await createInvitationRow(db, config, context, identityId, personId, unit, Number(profileId), 'APPROVED', context.userId, null, null);
  const link = await trySendInvite(db, config, created.id, email);
  await db.execute(sql`
    UPDATE access_requests SET status = 'APPROVED', reviewed_by = ${context.userId}::uuid, review_notes = ${input?.notes ?? ''}, reviewed_at = now() WHERE id = ${id}
  `);
  await auditFromContext(db, context, 'ACCESS_REQUEST_APPROVED', 'access_request', String(id), { status: 'PENDING' }, { status: 'APPROVED', profile: Number(profileId), person: personId }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  const view = requestView((await row<Row>(db, sql`
    SELECT ar.*, u.name unit_name, ap.name requested_profile_name
    FROM access_requests ar JOIN units u ON u.id = ar.unit
    LEFT JOIN access_profiles ap ON ap.id = ar.requested_profile WHERE ar.id = ${id}
  `))!);
  invalidateAccessCache();
  return { request: view, invitation: invitationView((await invitationById(db, created.id))!, created.code, link) };
}

export async function rejectAccessRequest(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  id: number,
  notes: string,
): Promise<Row> {
  await requirePermission(context, 'users.approve');
  const accessRequest = await row<Row>(db, sql`SELECT * FROM access_requests WHERE id = ${id}`);
  if (!accessRequest) throw new NotFoundError('Solicitação não encontrada.');
  if (string(accessRequest.status) !== 'PENDING') throw new BusinessError('Esta solicitação já foi analisada. Atualize a página para ver a situação atual.');
  const unit = Number(accessRequest.unit);
  await requireUnitAccess(context, unit);
  await db.execute(sql`
    UPDATE access_requests SET status = 'REJECTED', reviewed_by = ${context.userId}::uuid, review_notes = ${clean(notes)}, reviewed_at = now() WHERE id = ${id}
  `);
  await auditFromContext(db, context, 'ACCESS_REQUEST_REJECTED', 'access_request', String(id), { status: string(accessRequest.status) }, { status: 'REJECTED' }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return requestView((await row<Row>(db, sql`
    SELECT ar.*, u.name unit_name, ap.name requested_profile_name
    FROM access_requests ar JOIN units u ON u.id = ar.unit
    LEFT JOIN access_profiles ap ON ap.id = ar.requested_profile WHERE ar.id = ${id}
  `))!);
}

async function updateAccessImpl(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
  input: any,
): Promise<{ message: string }> {
  await requirePermission(context, 'users.manage');
  if (!input) throw new BusinessError('Informe o acesso.');
  if (context.appUserId != null && context.appUserId === appUserId) throw new AccessDeniedError('Você não pode alterar o próprio acesso. Peça a outro administrador para fazer a alteração.');
  const target = await row<Row>(db, sql`SELECT id, user_id, status FROM app_users WHERE id = ${appUserId}`);
  if (!target) throw new NotFoundError('Usuário não encontrado.');
  if (input.accessId != null) {
    await updateAccessRow(c, db, context, appUserId, input);
    invalidateAccessCache();
    return { message: 'Acesso atualizado.' };
  }
  await requireUnitAccess(context, Number(input.unit));
  if (!(await canManageProfileInUnit(db, context, Number(input.unit), Number(input.profileId)))) throw new AccessDeniedError('Você não pode conceder este perfil. Escolha um perfil permitido para sua unidade.');
  if (!(await canManageUser(db, context, appUserId, Number(input.unit)))) throw new AccessDeniedError('Você não pode gerenciar este usuário. Solicite a um administrador com permissão na unidade.');
  if ((await lastNetworkAdmin(db, appUserId)) && (!input.active || (await profileCode(db, Number(input.profileId))) !== 'NETWORK_ADMIN')) {
    throw new BusinessError('O último administrador do sistema não pode ser desativado ou perder o perfil. Cadastre outro administrador antes.');
  }
  const status = input.active ? 'ACTIVE' : 'SUSPENDED';
  await db.execute(sql`DELETE FROM user_access WHERE app_user = ${appUserId} AND unit = ${Number(input.unit)}`);
  await db.execute(sql`
    INSERT INTO user_access(user_id, app_user, profile, unit, active, status, valid_from, valid_until, created_by, updated_at, scope)
    VALUES (${target.user_id}::uuid, ${appUserId}, ${Number(input.profileId)}, ${Number(input.unit)}, ${Boolean(input.active)}, ${status},
      ${input.validFrom ?? null}, ${input.validUntil ?? null}, ${context.userId}::uuid, now(), (SELECT CASE code WHEN 'NETWORK_ADMIN' THEN 'NETWORK' WHEN 'TEACHER' THEN 'CLASS' WHEN 'STUDENT' THEN 'OWN' ELSE 'UNIT' END FROM access_profiles WHERE id = ${Number(input.profileId)}))
  `);
  await auditFromContext(db, context, 'ACCESS_UPDATED', 'user_access', String(appUserId), null, { profile: Number(input.profileId), active: Boolean(input.active) }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return { message: 'Acesso atualizado.' };
}

async function updateAccessRow(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
  input: any,
): Promise<void> {
  const current = await row<Row>(db, sql`SELECT id, unit, profile, active FROM user_access WHERE id = ${Number(input.accessId)} AND app_user = ${appUserId}`);
  if (!current) throw new NotFoundError('Vínculo de acesso não encontrado.');
  const unit = Number(current.unit);
  if (Number(input.unit) !== unit) throw new BusinessError('Unidade do acesso não confere. Selecione a unidade correta e tente novamente.');
  await requireUnitAccess(context, unit);
  if (!(await canManageProfileInUnit(db, context, unit, Number(input.profileId)))) throw new AccessDeniedError('Você não pode conceder este perfil. Escolha um perfil permitido para sua unidade.');
  if (!(await canManageUser(db, context, appUserId, unit))) throw new AccessDeniedError('Você não pode gerenciar este usuário. Solicite a um administrador com permissão na unidade.');
  const currentProfile = Number(current.profile);
  if ((await lastNetworkAdmin(db, appUserId)) && (await profileCode(db, currentProfile)) === 'NETWORK_ADMIN'
    && (!input.active || (await profileCode(db, Number(input.profileId))) !== 'NETWORK_ADMIN')) {
    throw new BusinessError('O último administrador do sistema não pode ser desativado ou perder o perfil. Cadastre outro administrador antes.');
  }
  const duplicate = await scalar<number>(db, sql`
    SELECT id FROM user_access WHERE app_user = ${appUserId} AND unit = ${unit} AND profile = ${Number(input.profileId)} AND id <> ${Number(input.accessId)}
  `);
  if (duplicate != null) throw new BusinessError('O usuário já possui este perfil nesta unidade. Escolha outro perfil ou outra unidade.');
  const status = input.active ? 'ACTIVE' : 'SUSPENDED';
  await db.execute(sql`
    UPDATE user_access SET profile = ${Number(input.profileId)}, active = ${Boolean(input.active)}, status = ${status},
      scope = (SELECT CASE code WHEN 'NETWORK_ADMIN' THEN 'NETWORK' WHEN 'TEACHER' THEN 'CLASS' WHEN 'STUDENT' THEN 'OWN' ELSE 'UNIT' END FROM access_profiles WHERE id = ${Number(input.profileId)}),
      valid_from = ${input.validFrom ?? null}, valid_until = ${input.validUntil ?? null}, updated_at = now() WHERE id = ${Number(input.accessId)}
  `);
  await auditFromContext(db, context, 'ACCESS_UPDATED', 'user_access', String(input.accessId), { profile: currentProfile, active: Boolean(current.active) }, { profile: Number(input.profileId), active: Boolean(input.active) }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
}

export async function userPermissions(db: Database, context: AuthContext, appUserId: number, unit: number): Promise<Row> {
  await requirePermission(context, 'users.read');
  const access = await row<Row>(db, sql`
    SELECT ua.id, ua.unit, u.name unit_name, ua.profile, ap.name profile_name, ap.code profile_code
    FROM user_access ua JOIN units u ON u.id = ua.unit JOIN access_profiles ap ON ap.id = ua.profile
    WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit}
    ORDER BY ua.active DESC, ua.id LIMIT 1
  `);
  if (!access) throw new NotFoundError('Vínculo de acesso não encontrado nesta unidade.');
  const accessId = Number(access.id);
  const profileId = Number(access.profile);
  const profileCodeValue = string(access.profile_code);
  const profilePerms = await profilePermissions(db, profileId);
  const effective = [...(await permissionsFor(db, appUserId, unit))].sort();
  const overrides = await overrideViews(db, accessId);
  const self = context.appUserId != null && context.appUserId === appUserId;
  const networkAdmin = profileCodeValue === 'NETWORK_ADMIN';
  const manageable = await canManageUser(db, context, appUserId, unit);
  const canEdit = hasPermission(context, 'users.permissions');
  const editable = canEdit && !self && !networkAdmin && manageable;
  const reason = networkAdmin
    ? ''
    : self
      ? 'Você não pode alterar o próprio acesso. Peça a outro administrador para fazer a alteração.'
      : !canEdit
        ? 'Seu perfil não pode alterar permissões.'
        : !manageable
          ? 'Você não pode gerenciar este usuário. Solicite a um administrador com permissão na unidade.'
          : '';
  return {
    appUserId,
    accessId,
    unitId: unit,
    unitName: string(access.unit_name),
    profileId,
    profileName: string(access.profile_name),
    profilePermissions: profilePerms,
    effectivePermissions: effective,
    overrides,
    editable,
    reason,
  };
}

async function updateUserPermissionsImpl(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
  input: any,
): Promise<Row> {
  await requirePermission(context, 'users.permissions');
  if (!input || Number(input.unit) <= 0) throw new BusinessError('Informe a unidade do acesso.');
  if (context.appUserId != null && context.appUserId === appUserId) throw new AccessDeniedError('Você não pode alterar o próprio acesso. Peça a outro administrador para fazer a alteração.');
  const access = await row<Row>(db, sql`
    SELECT ua.id, ua.unit, u.name unit_name, ua.profile, ap.name profile_name, ap.code profile_code
    FROM user_access ua JOIN units u ON u.id = ua.unit JOIN access_profiles ap ON ap.id = ua.profile
    WHERE ua.app_user = ${appUserId} AND ua.unit = ${Number(input.unit)}
    ORDER BY ua.active DESC, ua.id LIMIT 1
  `);
  if (!access) throw new NotFoundError('Vínculo de acesso não encontrado nesta unidade.');
  if (!(await canManageUser(db, context, appUserId, Number(input.unit)))) throw new AccessDeniedError('Você não pode gerenciar este usuário. Solicite a um administrador com permissão na unidade.');
  if (string(access.profile_code) === 'NETWORK_ADMIN') throw new BusinessError('As permissões do administrador da rede não podem ser alteradas individualmente.');
  const accessId = Number(access.id);
  const known = new Set(await allPermissions(db));
  const normalized = new Map<string, { effect: string; scope: string | null; resourceId: number | null }>();
  for (const override of input.overrides ?? []) {
    if (!override || blank(override.code)) continue;
    const code = clean(override.code);
    const effect = clean(override.effect).toUpperCase();
    const scope = clean(override.scope).toUpperCase();
    if (!known.has(code)) throw new BusinessError(`Permissão desconhecida: ${code}. Selecione uma permissão da lista disponível.`);
    if (!['GRANT', 'DENY'].includes(effect)) throw new BusinessError(`Efeito inválido para ${code}: use GRANT ou DENY.`);
    if (scope !== '' && !['OWN', 'CLASS', 'UNIT', 'NETWORK'].includes(scope)) throw new BusinessError(`Escopo inválido para ${code}. Escolha OWN, CLASS, UNIT ou NETWORK.`);
    if (normalized.has(code)) throw new BusinessError(`A permissão ${code} foi informada mais de uma vez. Remova a duplicidade antes de salvar.`);
    normalized.set(code, {
      effect,
      scope: scope === '' ? null : scope,
      resourceId: override.resourceId == null ? null : Number(override.resourceId),
    });
  }
  const before = await overrideViews(db, accessId);
  await db.execute(sql`DELETE FROM user_permission_overrides WHERE user_access = ${accessId}`);
  for (const [code, entry] of normalized) {
    await db.execute(sql`
      INSERT INTO user_permission_overrides(user_access, permission, effect, scope, resource_id, created_by)
      SELECT ${accessId}, p.id, ${entry.effect}, ${entry.scope}, ${entry.resourceId}, ${context.userId}::uuid
      FROM permissions p WHERE p.code = ${code}
    `);
  }
  await auditFromContext(db, context, 'USER_PERMISSIONS_UPDATED', 'user_access', String(accessId), { overrides: before }, { overrides: await overrideViews(db, accessId) }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return userPermissions(db, context, appUserId, Number(input.unit));
}

async function overrideViews(db: Database, accessId: number): Promise<Row[]> {
  const rows = await query<Row>(db, sql`
    SELECT p.code, o.effect, o.scope, o.resource_id "resourceId"
    FROM user_permission_overrides o JOIN permissions p ON p.id = o.permission
    WHERE o.user_access = ${accessId} ORDER BY p.code
  `);
  return rows.map((entry) => ({
    code: string(entry.code),
    effect: string(entry.effect),
    scope: entry.scope == null ? null : string(entry.scope),
    resourceId: entry.resourceId == null ? null : Number(entry.resourceId),
  }));
}

async function resetOperationalDataImpl(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  confirmation: string,
): Promise<{ message: string }> {
  if (!isNetworkAdmin(context)) throw new AccessDeniedError('Somente o administrador da rede pode resetar os dados operacionais.');
  await requirePermission(context, 'settings.manage');
  if (clean(confirmation) !== 'RESETAR') {
    throw new BusinessError('Digite exatamente RESETAR para confirmar a limpeza dos dados operacionais.');
  }
  await query(db, sql`SELECT asu.reset_operational_data()`);
  invalidateAccessCache();
  await auditFromContext(db, context, 'OPERATIONAL_DATA_RESET', 'database', null, null, { confirmation: 'RESETAR' }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  return { message: 'Dados operacionais removidos. O administrador do sistema foi preservado.' };
}

async function disableUserImpl(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
): Promise<{ message: string }> {
  await requirePermission(context, 'users.manage');
  if (context.appUserId != null && context.appUserId === appUserId) throw new AccessDeniedError('Você não pode desativar o próprio acesso. Peça a outro administrador para fazer a alteração.');
  const target = await row<Row>(db, sql`SELECT id, status FROM app_users WHERE id = ${appUserId}`);
  if (!target) throw new NotFoundError('Usuário não encontrado.');
  if (await lastNetworkAdmin(db, appUserId)) throw new BusinessError('O último administrador do sistema não pode ser desativado. Cadastre outro administrador antes.');
  for (const unit of await allowedUnits(db, appUserId)) {
    if (!(await canManageUser(db, context, appUserId, unit))) throw new AccessDeniedError('Você não pode desativar este usuário. Solicite a um administrador com permissão na unidade.');
  }
  await db.execute(sql`UPDATE app_users SET status = 'DISABLED', disabled_at = now(), updated_at = now() WHERE id = ${appUserId}`);
  await db.execute(sql`UPDATE user_sessions SET revoked_at = now() WHERE app_user = ${appUserId} AND revoked_at IS NULL`);
  await auditFromContext(db, context, 'USER_DISABLED', 'app_user', String(appUserId), { status: string(target.status) }, { status: 'DISABLED' }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return { message: 'Usuário desativado.' };
}

async function enableUserImpl(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
): Promise<{ message: string }> {
  await requirePermission(context, 'users.manage');
  const target = await row<Row>(db, sql`SELECT id, status FROM app_users WHERE id = ${appUserId}`);
  if (!target) throw new NotFoundError('Usuário não encontrado.');
  for (const unit of await allowedUnits(db, appUserId)) {
    if (!(await canManageUser(db, context, appUserId, unit))) throw new AccessDeniedError('Você não pode ativar este usuário. Solicite a um administrador com permissão na unidade.');
  }
  await db.execute(sql`UPDATE app_users SET status = 'ACTIVE', disabled_at = NULL, updated_at = now() WHERE id = ${appUserId}`);
  await auditFromContext(db, context, 'USER_ENABLED', 'app_user', String(appUserId), { status: string(target.status) }, { status: 'ACTIVE' }, { ip: c.get('ip'), userAgent: c.get('userAgent') });
  invalidateAccessCache();
  return { message: 'Usuário ativado.' };
}

export async function auditLog(db: Database, context: AuthContext, limit: number): Promise<Row[]> {
  await requirePermission(context, 'audit.read');
  const size = Math.max(1, Math.min(limit || 100, 200));
  let rows = await query<Row>(db, sql`
    SELECT a.id, a.occurred_at, a.action, a.entity_type, a.entity_id, a.before_data, a.after_data,
           a.actor_user_id, a.user_id, a.unit, u.name unit_name
    FROM audit_log a LEFT JOIN units u ON u.id = a.unit
    ORDER BY a.occurred_at DESC LIMIT ${size}
  `);
  if (!isNetworkAdmin(context)) rows = rows.filter((entry) => inSelectedUnit(context, entry));
  return rows.map((entry) => ({
    id: Number(entry.id),
    occurredAt: timestamp(entry.occurred_at),
    actor: string(entry.actor_user_id ?? entry.user_id),
    unitName: string(entry.unit_name),
    action: string(entry.action),
    entityType: string(entry.entity_type),
    entityId: string(entry.entity_id),
    beforeData: string(entry.before_data),
    afterData: string(entry.after_data),
  }));
}

async function managementRows(db: Database): Promise<Row[]> {
  return query<Row>(db, sql`
    SELECT pm.managed_profile, pm.requires_approval, m.code manager_code
    FROM profile_management pm JOIN access_profiles m ON m.id = pm.manager_profile
  `);
}

async function canManageProfile(db: Database, context: AuthContext, profileId: number): Promise<boolean> {
  return canManageProfileWith(isNetworkAdmin(context), [...context.profileCodes], await managementRows(db), profileId);
}

function canManageProfileWith(
  networkAdmin: boolean,
  managerCodes: string[],
  rows: Row[],
  profileId: number,
): boolean {
  if (networkAdmin) return true;
  for (const entry of rows) {
    if (managerCodes.includes(string(entry.manager_code)) && Number(entry.managed_profile) === profileId) return true;
  }
  return false;
}

async function canManageProfileInUnit(db: Database, context: AuthContext, unit: number, profileId: number): Promise<boolean> {
  if (isNetworkAdmin(context)) return true;
  const codes = [...(await profileCodesFor(db, context.appUserId, unit))];
  return canManageProfileWith(false, codes, await managementRows(db), profileId);
}

async function requiresApprovalInUnit(db: Database, context: AuthContext, unit: number, profileId: number): Promise<boolean> {
  if (isNetworkAdmin(context)) return false;
  const codes = [...(await profileCodesFor(db, context.appUserId, unit))];
  for (const entry of await managementRows(db)) {
    if (codes.includes(string(entry.manager_code)) && Number(entry.managed_profile) === profileId) {
      return Boolean(entry.requires_approval);
    }
  }
  return false;
}

async function canManageUser(db: Database, context: AuthContext, targetAppUserId: number, unit: number): Promise<boolean> {
  if (context.appUserId != null && context.appUserId === targetAppUserId) return false;
  if ((await targetHasNetworkAdmin(db, targetAppUserId)) && !isNetworkAdmin(context)) return false;
  const targetProfiles = await profileCodesFor(db, targetAppUserId, unit);
  if (targetProfiles.size === 0) return isNetworkAdmin(context);
  if (targetProfiles.has('NETWORK_ADMIN') && !isNetworkAdmin(context)) return false;
  const networkAdmin = isNetworkAdmin(context);
  const managerCodes = networkAdmin ? [] : [...(await profileCodesFor(db, context.appUserId, unit))];
  const rows = await managementRows(db);
  for (const code of targetProfiles) {
    const profileId = await scalar<number>(db, sql`SELECT id FROM access_profiles WHERE code = ${code}`);
    if (profileId == null || !canManageProfileWith(networkAdmin, managerCodes, rows, Number(profileId))) return false;
  }
  return true;
}

async function targetHasNetworkAdmin(db: Database, appUserId: number): Promise<boolean> {
  return exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM user_access ua JOIN access_profiles ap ON ap.id = ua.profile
    WHERE ua.app_user = ${appUserId} AND ua.active AND ua.status = 'ACTIVE' AND ap.code = 'NETWORK_ADMIN'
      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
  `);
}

async function lastNetworkAdmin(db: Database, appUserId: number): Promise<boolean> {
  if (!(await targetHasNetworkAdmin(db, appUserId))) return false;
  const total = await scalar<number>(db, sql`
    SELECT count(DISTINCT au.id) FROM app_users au
    JOIN user_access ua ON ua.app_user = au.id
    JOIN access_profiles ap ON ap.id = ua.profile
    WHERE au.status = 'ACTIVE' AND ua.active AND ua.status = 'ACTIVE' AND ap.code = 'NETWORK_ADMIN'
      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
  `);
  return total != null && Number(total) <= 1;
}

interface CreatedInvitation {
  id: number;
  code: string;
}

async function createInvitationRow(
  db: Database,
  config: AppConfig,
  context: AuthContext,
  identityId: number,
  personId: number,
  unit: number,
  profileId: number,
  status: string,
  approvedBy: string,
  validFrom: string | null,
  validUntil: string | null,
): Promise<CreatedInvitation> {
  const code = randomCode();
  const token = randomToken();
  const id = await scalar<number>(db, sql`
    INSERT INTO access_invitations(token_hash, code_hash, person_identity, person, unit, profile, valid_from, valid_until,
      status, created_by, approved_by, expires_at)
    VALUES (${await sha256Hex(token)}, ${await sha256Hex(code)}, ${identityId}, ${personId}, ${unit}, ${profileId},
      ${validFrom}, ${validUntil}, ${status}, ${context.userId}::uuid, ${approvedBy}::uuid,
      now() + (${config.inviteExpiryDays} * interval '1 day'))
    RETURNING id
  `);
  return { id: Number(id), code };
}

async function trySendInvite(db: Database, config: AppConfig, id: number, email: string): Promise<string | null> {
  if (!config.serviceRoleKey || blank(email)) return null;
  try {
    const link = await supabase.invite(config, email);
    await db.execute(sql`UPDATE access_invitations SET status = 'SENT' WHERE id = ${id} AND status = 'APPROVED'`);
    return link;
  } catch {
    return null;
  }
}

async function emailForInvitation(db: Database, id: number): Promise<string> {
  return string(await scalar<string>(db, sql`
    SELECT pi.email FROM access_invitations i JOIN person_identity pi ON pi.id = i.person_identity WHERE i.id = ${id}
  `));
}

async function invitationById(db: Database, id: number): Promise<Row | null> {
  return row<Row>(db, sql`
    SELECT i.id, i.person, coalesce(pi.email, '') email, coalesce(pi.full_name, '') person_name,
           i.unit, u.name unit_name, i.profile, ap.name profile_name, i.status,
           i.expires_at, i.valid_from, i.valid_until, i.created_at, i.created_by, i.approved_by
    FROM access_invitations i
    JOIN units u ON u.id = i.unit
    JOIN access_profiles ap ON ap.id = i.profile
    LEFT JOIN person_identity pi ON pi.id = i.person_identity
    WHERE i.id = ${id}
  `);
}

function invitationView(entry: Row, code: string | null, link: string | null): Row {
  return {
    id: Number(entry.id),
    personId: entry.person == null ? null : Number(entry.person),
    email: string(entry.email),
    personName: string(entry.person_name),
    unitId: Number(entry.unit),
    unitName: string(entry.unit_name),
    profileId: Number(entry.profile),
    profileName: string(entry.profile_name),
    status: string(entry.status),
    expiresAt: timestamp(entry.expires_at),
    validFrom: dateOnly(entry.valid_from),
    validUntil: dateOnly(entry.valid_until),
    createdAt: timestamp(entry.created_at),
    createdBy: string(entry.created_by),
    approvedBy: string(entry.approved_by),
    inviteLink: link,
    code,
  };
}

function requestView(entry: Row): Row {
  return {
    id: Number(entry.id),
    fullName: string(entry.full_name),
    cpf: string(entry.cpf_digits),
    email: string(entry.email),
    phone: string(entry.phone_digits),
    birthDate: dateOnly(entry.birth_date),
    unitId: Number(entry.unit),
    unitName: string(entry.unit_name),
    requestedProfileId: entry.requested_profile == null ? null : Number(entry.requested_profile),
    requestedProfileName: string(entry.requested_profile_name),
    message: string(entry.message),
    status: string(entry.status),
    createdAt: timestamp(entry.created_at),
    reviewedAt: timestamp(entry.reviewed_at),
    reviewNotes: string(entry.review_notes),
  };
}

function userAccessView(entry: Row): Row {
  const name = blank(entry.name) ? string(entry.email) : string(entry.name);
  return {
    appUserId: Number(entry.app_user),
    userId: string(entry.user_id),
    name,
    email: string(entry.email),
    status: string(entry.status),
    unitId: entry.unit == null ? null : Number(entry.unit),
    unitName: string(entry.unit_name),
    profileId: entry.profile == null ? null : Number(entry.profile),
    profileName: string(entry.profile_name),
    active: Boolean(entry.active),
    validFrom: dateOnly(entry.valid_from),
    validUntil: dateOnly(entry.valid_until),
    lastLoginAt: timestamp(entry.last_login_at),
    accessId: entry.access_id == null ? null : Number(entry.access_id),
    hasPhoto: Boolean(entry.has_photo),
  };
}

async function personRow(db: Database, unit: number, personId: number): Promise<Row | null> {
  return row<Row>(db, sql`SELECT id, unit, name, email, phone, birth FROM people WHERE id = ${personId} AND unit = ${unit}`);
}

async function findOrCreatePerson(
  db: Database,
  unit: number,
  name: string,
  email: string,
  phone: string,
  birth: string,
  profileId: number,
): Promise<number> {
  const category = categoryForProfile(await profileCode(db, profileId));
  const existing = await row<Row>(db, sql`
    SELECT id, birth FROM people WHERE unit = ${unit} AND (
      (coalesce(${clean(email)}, '') <> '' AND lower(coalesce(email, '')) = lower(${clean(email)}))
      OR (coalesce(${digits(phone)}, '') <> '' AND regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') = ${digits(phone)})
    ) LIMIT 1
  `);
  if (existing) {
    if (category === 'Professor') requireEducatorAge(string(existing.birth));
    return Number(existing.id);
  }
  if (category === 'Professor') requireEducatorAge(birth);
  const id = await scalar<number>(db, sql`
    INSERT INTO people(unit, name, category, email, phone, birth)
    VALUES (${unit}, ${clean(name)}, ${category}, ${clean(email)}, ${clean(phone)}, ${clean(birth)})
    RETURNING id
  `);
  return Number(id);
}

async function upsertIdentity(
  db: Database,
  name: string,
  email: string,
  cpf: string | null,
  phone: string,
  birth: string | null,
): Promise<number> {
  const cpfDigits = digits(cpf);
  const phoneDigits = digits(phone);
  let existing: Row | null = null;
  if (!blank(email)) {
    existing = await row<Row>(db, sql`SELECT id FROM person_identity WHERE lower(email) = lower(${email})`);
  }
  if (!existing && !blank(cpfDigits)) {
    existing = await row<Row>(db, sql`SELECT id FROM person_identity WHERE cpf_digits = ${cpfDigits}`);
  }
  if (existing) {
    const id = Number(existing.id);
    await db.execute(sql`
      UPDATE person_identity SET full_name = ${clean(name)}, email = coalesce(nullif(${clean(email)}, ''), email),
        cpf_digits = coalesce(nullif(${cpfDigits}, ''), cpf_digits),
        phone_digits = coalesce(nullif(${phoneDigits}, ''), phone_digits),
        birth_date = coalesce(${birth}, birth_date), updated_at = now()
      WHERE id = ${id}
    `);
    return id;
  }
  const id = await scalar<number>(db, sql`
    INSERT INTO person_identity(full_name, cpf_digits, email, phone_digits, birth_date)
    VALUES (${clean(name)}, ${blank(cpfDigits) ? null : cpfDigits}, ${blank(email) ? null : email},
      ${blank(phoneDigits) ? null : phoneDigits}, ${birth}) RETURNING id
  `);
  return Number(id);
}

async function profileCode(db: Database, profileId: number): Promise<string> {
  return string(await scalar<string>(db, sql`SELECT code FROM access_profiles WHERE id = ${profileId}`));
}

function categoryForProfile(code: string): string {
  switch (code) {
    case 'STUDENT':
      return 'Aluno';
    case 'TEACHER':
      return 'Professor';
    case 'SECRETARY':
      return 'Secretário';
    case 'UNIT_DIRECTOR':
      return 'Diretor';
    case 'NETWORK_ADMIN':
      return 'Administrador do sistema';
    default:
      return 'Secretário';
  }
}

function firstNonBlank(...values: unknown[]): string {
  for (const value of values) if (!blank(value)) return clean(value);
  return '';
}

export function updateUserPermissions(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
  input: any,
): Promise<Row> {
  return transaction(db, (txDb) => updateUserPermissionsImpl(c, txDb, context, appUserId, input));
}

export function resetOperationalData(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  confirmation: string,
): Promise<{ message: string }> {
  return transaction(db, (txDb) => resetOperationalDataImpl(c, txDb, context, confirmation));
}

export function updateAccess(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
  input: any,
): Promise<{ message: string }> {
  return transaction(db, (txDb) => updateAccessImpl(c, txDb, context, appUserId, input));
}

export function disableUser(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
): Promise<{ message: string }> {
  return transaction(db, (txDb) => disableUserImpl(c, txDb, context, appUserId));
}

export function enableUser(
  c: Context<AppEnv>,
  db: Database,
  context: AuthContext,
  appUserId: number,
): Promise<{ message: string }> {
  return transaction(db, (txDb) => enableUserImpl(c, txDb, context, appUserId));
}
