import type { AppConfig } from '../env';
import { BusinessError, UnauthorizedError } from '../lib/errors';
import { clean } from '../lib/values';

export interface SupabaseSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  userId: string;
  email: string;
}

export interface SupabaseUser {
  id: string;
  email: string;
  phone: string;
}

function configured(config: AppConfig): boolean {
  return Boolean(config.supabaseUrl && config.anonKey);
}

async function call(
  config: AppConfig,
  path: string,
  init: RequestInit,
  apiKey: string,
): Promise<Response> {
  return fetch(`${config.supabaseUrl}${path}`, {
    ...init,
    headers: {
      apikey: apiKey,
      ...(init.headers ?? {}),
    },
  });
}

function sessionFrom(payload: Record<string, unknown> | null): SupabaseSession {
  if (!payload || typeof payload.access_token !== 'string') {
    throw new UnauthorizedError('Não foi possível concluir a autenticação.');
  }
  const user = (payload.user ?? {}) as Record<string, unknown>;
  const userId = typeof user.id === 'string' ? user.id : '';
  if (!userId) throw new UnauthorizedError('Não foi possível concluir a autenticação.');
  return {
    accessToken: payload.access_token,
    refreshToken: typeof payload.refresh_token === 'string' ? payload.refresh_token : '',
    expiresIn: typeof payload.expires_in === 'number' ? payload.expires_in : 3600,
    userId,
    email: typeof user.email === 'string' ? user.email : '',
  };
}

function requireConfigured(config: AppConfig): void {
  if (!configured(config)) {
    throw new BusinessError('Autenticação não configurada. Defina SUPABASE_URL e SUPABASE_ANON_KEY.');
  }
}

export async function login(config: AppConfig, email: string, password: string): Promise<SupabaseSession> {
  requireConfigured(config);
  let response: Response;
  try {
    response = await call(
      config,
      '/auth/v1/token?grant_type=password',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      },
      config.anonKey,
    );
  } catch {
    throw new BusinessError('Serviço de autenticação indisponível. Tente novamente.');
  }
  if (response.status === 400 || response.status === 401) {
    throw new UnauthorizedError('E-mail ou senha inválidos.');
  }
  if (response.status === 429) {
    throw new BusinessError('Muitas tentativas. Aguarde alguns minutos e tente novamente.');
  }
  if (!response.ok) throw new BusinessError('Serviço de autenticação indisponível. Tente novamente.');
  return sessionFrom((await response.json()) as Record<string, unknown>);
}

export async function sendOtp(config: AppConfig, email: string): Promise<void> {
  requireConfigured(config);
  let response: Response;
  try {
    response = await call(
      config,
      '/auth/v1/otp',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, create_user: false }),
      },
      config.anonKey,
    );
  } catch {
    throw new BusinessError('Serviço de e-mail indisponível. Tente novamente.');
  }
  if (response.status === 429) {
    throw new BusinessError('Muitos códigos solicitados. Aguarde alguns minutos e tente novamente.');
  }
  if (!response.ok) throw new BusinessError('Não foi possível enviar o código de verificação. Aguarde alguns minutos e tente novamente.');
}

export async function verifyOtp(config: AppConfig, email: string, code: string): Promise<SupabaseSession> {
  requireConfigured(config);
  let response: Response;
  try {
    response = await call(
      config,
      '/auth/v1/verify',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ type: 'email', email, token: code }),
      },
      config.anonKey,
    );
  } catch {
    throw new BusinessError('Serviço de autenticação indisponível. Tente novamente.');
  }
  if (response.status === 400 || response.status === 401 || response.status === 403) {
    throw new UnauthorizedError('Código inválido ou expirado.');
  }
  if (!response.ok) throw new BusinessError('Serviço de autenticação indisponível. Tente novamente.');
  return sessionFrom((await response.json()) as Record<string, unknown>);
}

export async function user(config: AppConfig, accessToken: string): Promise<SupabaseUser> {
  requireConfigured(config);
  let response: Response;
  try {
    response = await call(
      config,
      '/auth/v1/user',
      {
        method: 'GET',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      config.anonKey,
    );
  } catch {
    throw new BusinessError('Serviço de autenticação indisponível. Tente novamente.');
  }
  if (!response.ok) throw new UnauthorizedError('Sessão expirada. Faça login novamente.');
  const payload = (await response.json()) as Record<string, unknown>;
  return {
    id: clean(payload.id),
    email: clean(payload.email),
    phone: clean(payload.phone),
  };
}

export async function refresh(config: AppConfig, refreshToken: string): Promise<SupabaseSession> {
  requireConfigured(config);
  let response: Response;
  try {
    response = await call(
      config,
      '/auth/v1/token?grant_type=refresh_token',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refresh_token: refreshToken }),
      },
      config.anonKey,
    );
  } catch {
    throw new BusinessError('Serviço de autenticação indisponível. Tente novamente.');
  }
  if (!response.ok) throw new UnauthorizedError('Sessão expirada. Faça login novamente.');
  return sessionFrom((await response.json()) as Record<string, unknown>);
}

export async function logout(config: AppConfig, accessToken: string | null): Promise<void> {
  if (!configured(config) || !accessToken) return;
  try {
    await call(
      config,
      '/auth/v1/logout?scope=local',
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${accessToken}` },
      },
      config.anonKey,
    );
  } catch {
    // A sessão local é revogada de qualquer forma.
  }
}

export async function invite(config: AppConfig, email: string): Promise<string | null> {
  requireConfigured(config);
  if (!config.serviceRoleKey) {
    throw new BusinessError('SUPABASE_SERVICE_ROLE_KEY não configurada para enviar convites. Configure a chave no ambiente e tente novamente.');
  }
  let response: Response;
  try {
    response = await call(
      config,
      '/auth/v1/invite',
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.serviceRoleKey}` },
        body: JSON.stringify({ email }),
      },
      config.serviceRoleKey,
    );
  } catch {
    throw new BusinessError('Serviço de convite indisponível. Tente novamente.');
  }
  if (response.status === 422) return null;
  if (!response.ok) throw new BusinessError('Não foi possível enviar o convite por e-mail. Verifique o endereço e tente novamente.');
  const payload = (await response.json()) as Record<string, unknown>;
  return typeof payload.action_link === 'string' ? payload.action_link : null;
}
