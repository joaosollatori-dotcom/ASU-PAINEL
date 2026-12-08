export interface AuthContext {
  userId: string;
  email: string;
  appUserId: number | null;
  displayName: string;
  personIdentityId: number | null;
  dev: boolean;
  networkAdmin: boolean;
  unitId: number | null;
  allowedUnits: number[];
  permissions: Set<string>;
  profileCodes: Set<string>;
}

export function developmentContext(email = 'dev@asu.local'): AuthContext {
  return {
    userId: crypto.randomUUID(),
    email,
    appUserId: 0,
    displayName: email === 'dev@asu.local' ? 'Desenvolvimento' : email.split('@')[0],
    personIdentityId: null,
    dev: true,
    networkAdmin: true,
    unitId: null,
    allowedUnits: [1, 2],
    permissions: new Set(['*']),
    profileCodes: new Set(['NETWORK_ADMIN']),
  };
}

export function hasPermission(context: AuthContext, permission: string): boolean {
  return context.dev || context.networkAdmin || context.permissions.has('*') || context.permissions.has(permission);
}

export function isNetworkAdmin(context: AuthContext): boolean {
  return context.dev || context.networkAdmin || context.profileCodes.has('NETWORK_ADMIN');
}
