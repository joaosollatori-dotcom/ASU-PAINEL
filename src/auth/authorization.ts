import { exists, query, scalar, sql, type Database } from '../db/client';
import { AccessDeniedError } from '../lib/errors';
import { string } from '../lib/values';
import { hasPermission, isNetworkAdmin, type AuthContext } from './context';

export type AccessScope = 'OWN' | 'CLASS' | 'UNIT' | 'NETWORK';

export interface ResourceRef {
  unit: number;
  classId?: number | null;
  studentId?: number | null;
  teacherId?: number | null;
  ownerPersonId?: number | null;
}

export interface PermissionScope {
  scope: AccessScope;
  resourceId: number | null;
}

const scopeRank: Record<AccessScope, number> = { OWN: 10, CLASS: 30, UNIT: 60, NETWORK: 100 };

function asScope(value: unknown): AccessScope {
  const code = string(value).toUpperCase();
  return code === 'OWN' || code === 'CLASS' || code === 'UNIT' || code === 'NETWORK' ? code : 'UNIT';
}

export async function scopeFor(db: Database, appUserId: number | null, unit: number): Promise<AccessScope> {
  if (appUserId == null) return 'OWN';
  if (await isNetworkAdminContext(db, appUserId)) return 'NETWORK';
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT ua.scope FROM user_access ua
    WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit} AND ua.active AND ua.status = 'ACTIVE'
      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
  `);
  let result: AccessScope = 'OWN';
  for (const row of rows) {
    const scope = asScope(row.scope);
    if (scopeRank[scope] > scopeRank[result]) result = scope;
  }
  return result;
}

async function isNetworkAdminContext(db: Database, appUserId: number): Promise<boolean> {
  return exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM user_access ua JOIN access_profiles ap ON ap.id = ua.profile
    WHERE ua.app_user = ${appUserId} AND ua.active AND ua.status = 'ACTIVE' AND ap.code = 'NETWORK_ADMIN'
      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date))
  `);
}

export async function permissionScopes(
  db: Database,
  appUserId: number | null,
  unit: number,
): Promise<Map<string, PermissionScope>> {
  const result = new Map<string, PermissionScope>();
  if (appUserId == null) return result;
  if (await isNetworkAdminContext(db, appUserId)) {
    const all = await query<Record<string, unknown>>(db, sql`SELECT code FROM permissions`);
    for (const row of all) result.set(string(row.code), { scope: 'NETWORK', resourceId: null });
    return result;
  }

  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT p.code, ua.scope base_scope, o.effect, o.scope override_scope, o.resource_id
    FROM user_access ua
    JOIN profile_permissions pp ON pp.profile = ua.profile
    JOIN permissions p ON p.id = pp.permission
    LEFT JOIN user_permission_overrides o ON o.user_access = ua.id AND o.permission = p.id
    WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit} AND ua.active AND ua.status = 'ACTIVE'
      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
    UNION ALL
    SELECT p.code, ua.scope base_scope, o.effect, o.scope override_scope, o.resource_id
    FROM user_permission_overrides o
    JOIN permissions p ON p.id = o.permission
    JOIN user_access ua ON ua.id = o.user_access
    WHERE ua.app_user = ${appUserId} AND ua.unit = ${unit} AND ua.active AND ua.status = 'ACTIVE'
      AND (ua.valid_from IS NULL OR ua.valid_from <= current_date)
      AND (ua.valid_until IS NULL OR ua.valid_until >= current_date)
      AND o.effect = 'GRANT'
  `);

  const denied = new Set<string>();
  for (const row of rows) {
    const code = string(row.code);
    if (string(row.effect).toUpperCase() === 'DENY') {
      denied.add(code);
      result.delete(code);
      continue;
    }
    if (denied.has(code)) continue;
    const overrideScope = row.override_scope == null ? null : asScope(row.override_scope);
    const scope = overrideScope ?? asScope(row.base_scope);
    const resourceId = row.resource_id == null ? null : Number(row.resource_id);
    const current = result.get(code);
    if (!current || scopeRank[scope] > scopeRank[current.scope]) {
      result.set(code, { scope, resourceId });
    }
  }
  return result;
}

export async function ownPersonId(db: Database, appUserId: number | null, unit: number): Promise<number | null> {
  if (appUserId == null) return null;
  const value = await scalar<number>(db, sql`
    SELECT person FROM user_people WHERE app_user = ${appUserId} AND unit = ${unit} ORDER BY person LIMIT 1
  `);
  return value == null ? null : Number(value);
}

export async function accessibleClassIds(db: Database, appUserId: number | null, unit: number): Promise<number[]> {
  if (appUserId == null) return [];
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT DISTINCT s.class FROM subjects s
    JOIN user_people up ON up.person = s.teacher AND up.unit = s.unit
    WHERE s.unit = ${unit} AND up.app_user = ${appUserId}
    ORDER BY s.class
  `);
  return rows.map((row) => Number(row.class));
}

export async function canAccessResource(
  db: Database,
  context: AuthContext,
  permission: string,
  resource: ResourceRef,
): Promise<boolean> {
  if (!hasPermission(context, permission)) return false;
  if (!Number.isFinite(resource.unit) || resource.unit <= 0) return false;
  if (!context.allowedUnits.includes(resource.unit)) return false;
  if (context.unitId != null && context.unitId !== resource.unit && !isNetworkAdmin(context)) return false;

  const scopes = await permissionScopes(db, context.appUserId, resource.unit);
  const entry = scopes.get(permission);
  if (!entry) return false;

  if (entry.scope === 'NETWORK' || entry.scope === 'UNIT') return true;
  if (entry.scope === 'CLASS') {
    if (resource.classId == null) return false;
    if (entry.resourceId != null) return resource.classId === entry.resourceId;
    if (isNetworkAdmin(context)) return true;
    const classes = await accessibleClassIds(db, context.appUserId, resource.unit);
    return classes.includes(resource.classId);
  }

  const person = await ownPersonId(db, context.appUserId, resource.unit);
  if (person == null) return false;
  return resource.studentId === person || resource.ownerPersonId === person || resource.teacherId === person;
}

export async function requireResource(
  db: Database,
  context: AuthContext,
  permission: string,
  resource: ResourceRef,
): Promise<void> {
  if (!(await canAccessResource(db, context, permission, resource))) {
    throw new AccessDeniedError('Você não tem permissão para acessar este registro. Solicite acesso ao administrador da unidade.');
  }
}

export async function classResource(db: Database, unit: number, classId: number): Promise<ResourceRef> {
  return { unit, classId };
}
