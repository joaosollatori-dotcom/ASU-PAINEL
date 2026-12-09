import { Hono } from 'hono';
import type { AppEnv } from '../types';
import { config } from '../env';
import { fileResponse, noContent } from '../lib/http';
import {
  accessRequestInputSchema,
  loginInputSchema,
  magicLinkInputSchema,
  profileInputSchema,
  resendInputSchema,
  unitSelectionInputSchema,
  verifyInputSchema,
} from '../lib/validation';
import { parseBody } from '../lib/validation';
import { markDiagnosticStage } from '../lib/telemetry';
import {
  login,
  magic,
  me,
  logout,
  ownPhoto,
  ownSessions,
  refreshSession,
  removeOwnPhoto,
  revokeOwnSession,
  requestAccess,
  resend,
  saveOwnPhoto,
  selectUnit,
  updateProfile,
  verify,
} from '../auth/access-service';

export const auth = new Hono<AppEnv>();

auth.post('/api/v1/auth/login', async (c) => {
  markDiagnosticStage(c, 'auth.login.validate_input');
  const input = await parseBody(c, loginInputSchema);
  markDiagnosticStage(c, 'auth.login.service');
  return c.json(await login(c, c.get('db'), config(c.env), input.email, input.password));
});

auth.post('/api/v1/auth/verify', async (c) => {
  const input = await parseBody(c, verifyInputSchema);
  return c.json(await verify(c, c.get('db'), config(c.env), input.challengeId, input.code));
});

auth.post('/api/v1/auth/magic', async (c) => {
  const input = await parseBody(c, magicLinkInputSchema);
  return c.json(await magic(c, c.get('db'), config(c.env), input.accessToken, input.refreshToken ?? '', input.expiresIn ?? null));
});

auth.post('/api/v1/auth/resend', async (c) => {
  const input = await parseBody(c, resendInputSchema);
  return c.json(await resend(c, c.get('db'), config(c.env), input.challengeId));
});

auth.post('/api/v1/auth/refresh', async (c) => {
  return c.json(await refreshSession(c, c.get('db'), config(c.env)));
});

auth.post('/api/v1/auth/logout', async (c) => {
  return c.json(await logout(c, c.get('db'), config(c.env), c.get('auth')));
});

auth.get('/api/v1/auth/me', async (c) => {
  markDiagnosticStage(c, 'auth.me.response');
  return c.json(await me(c.get('db'), c.get('auth'), null));
});

auth.put('/api/v1/auth/me', async (c) => {
  const input = await parseBody(c, profileInputSchema);
  return c.json(await updateProfile(c, c.get('db'), c.get('auth'), input));
});

auth.get('/api/v1/auth/me/sessions', async (c) =>
  c.json(await ownSessions(c.get('db'), c.get('auth'), c.get('token'))),
);

auth.delete('/api/v1/auth/me/sessions/:id', async (c) => {
  await revokeOwnSession(c.get('db'), c.get('auth'), c.get('token'), c.req.param('id'));
  return noContent(c);
});

auth.get('/api/v1/auth/me/photo', async (c) => {
  const result = await ownPhoto(c.get('db'), c.get('auth'));
  return fileResponse(c, result.data, result.mimeType);
});

auth.post('/api/v1/auth/me/photo', async (c) => {
  const form = await c.req.formData();
  return c.json(await saveOwnPhoto(c.get('db'), c.get('auth'), form.get('file') as File | null));
});

auth.delete('/api/v1/auth/me/photo', async (c) => {
  return c.json(await removeOwnPhoto(c.get('db'), c.get('auth')));
});

auth.post('/api/v1/auth/select-unit', async (c) => {
  const input = await parseBody(c, unitSelectionInputSchema);
  return c.json(await selectUnit(c, c.get('db'), config(c.env), c.get('auth'), input.unit));
});

auth.post('/api/v1/auth/access-request', async (c) => {
  const input = await parseBody(c, accessRequestInputSchema);
  return c.json(await requestAccess(c, c.get('db'), input.fullName, input.cpf, input.email, input.phone, input.birthDate, input.unit, input.message));
});
