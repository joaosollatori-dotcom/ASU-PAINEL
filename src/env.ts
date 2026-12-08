export interface Env {
  HYPERDRIVE: Hyperdrive;
  ASSETS: Fetcher;

  AUTH_ENABLED?: string;
  AUTH_COOKIE_SECURE?: string;
  AUTH_COOKIE_SAME_SITE?: string;
  AUTH_EMAIL_VERIFICATION_ENABLED?: string;
  AUTH_OTP_EXPIRY_MINUTES?: string;
  AUTH_SESSION_HOURS?: string;
  AUTH_INVITE_EXPIRY_DAYS?: string;
  CORS_ALLOWED_ORIGINS?: string;

  LAUNCH_MODE_ENABLED?: string;
  LAUNCH_VIDEO_URL?: string;
  LAUNCH_OWNER_KEY?: string;

  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  SUPABASE_JWT_SECRET?: string;
}

export interface AppConfig {
  authEnabled: boolean;
  cookieSecure: boolean;
  cookieSameSite: 'Lax' | 'Strict' | 'None';
  emailVerificationEnabled: boolean;
  otpExpiryMinutes: number;
  sessionHours: number;
  inviteExpiryDays: number;
  allowedOrigins: string[];
  launchModeEnabled: boolean;
  launchVideoUrl: string;
  launchOwnerKey: string;
  supabaseUrl: string;
  anonKey: string;
  serviceRoleKey: string;
  jwtSecret: string;
}

function bool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return value === 'true' || value === '1';
}

function num(value: string | undefined, fallback: number): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function config(env: Env): AppConfig {
  const sameSite = (env.AUTH_COOKIE_SAME_SITE || 'Lax').trim();
  return {
    authEnabled: bool(env.AUTH_ENABLED, false),
    cookieSecure: bool(env.AUTH_COOKIE_SECURE, false),
    cookieSameSite: (['Lax', 'Strict', 'None'].includes(sameSite) ? sameSite : 'Lax') as AppConfig['cookieSameSite'],
    emailVerificationEnabled: bool(env.AUTH_EMAIL_VERIFICATION_ENABLED, true),
    otpExpiryMinutes: num(env.AUTH_OTP_EXPIRY_MINUTES, 60),
    sessionHours: num(env.AUTH_SESSION_HOURS, 24),
    inviteExpiryDays: num(env.AUTH_INVITE_EXPIRY_DAYS, 7),
    allowedOrigins: (env.CORS_ALLOWED_ORIGINS || '')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean),
    launchModeEnabled: bool(env.LAUNCH_MODE_ENABLED, false),
    launchVideoUrl: (env.LAUNCH_VIDEO_URL || '').trim(),
    launchOwnerKey: (env.LAUNCH_OWNER_KEY || '').trim(),
    supabaseUrl: (env.SUPABASE_URL || '').trim().replace(/\/+$/, ''),
    anonKey: (env.SUPABASE_ANON_KEY || '').trim(),
    serviceRoleKey: (env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
    jwtSecret: (env.SUPABASE_JWT_SECRET || '').trim(),
  };
}
