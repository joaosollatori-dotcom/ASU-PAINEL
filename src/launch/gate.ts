import type { Context, Next } from 'hono';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { Hono } from 'hono';
import { config } from '../env';
import type { AppEnv } from '../types';

const OWNER_COOKIE = 'asu_launch_owner';
const OWNER_COOKIE_DAYS = 7;
const encoder = new TextEncoder();

const PUBLIC_PATHS = new Set([
  '/lancamento',
  '/lancamento.html',
  '/lancamento.css',
  '/lancamento.js',
  '/lancamento.mp4',
  '/lancamento-config.json',
  '/proprietario',
  '/proprietario.html',
  '/acesso-proprietario',
  '/favicon.svg',
  '/health',
  '/health/ready',
  '/health/schema',
  '/actuator/health',
]);

function base64Url(bytes: ArrayBuffer): string {
  const data = new Uint8Array(bytes);
  let binary = '';
  for (const byte of data) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

async function signature(key: string, value: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    encoder.encode(key),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  return base64Url(await crypto.subtle.sign('HMAC', cryptoKey, encoder.encode(value)));
}

function constantTimeEqual(left: string, right: string): boolean {
  const length = Math.max(left.length, right.length);
  let difference = left.length ^ right.length;
  for (let index = 0; index < length; index += 1) {
    difference |= (left.charCodeAt(index) || 0) ^ (right.charCodeAt(index) || 0);
  }
  return difference === 0;
}

export async function createOwnerCookieValue(key: string, expiresAt: number): Promise<string> {
  const expiration = String(Math.floor(expiresAt));
  return `${expiration}.${await signature(key, expiration)}`;
}

async function validOwnerCookie(value: string | undefined, key: string): Promise<boolean> {
  if (!value || !key) return false;
  const separator = value.indexOf('.');
  if (separator < 1) return false;
  const expiration = value.slice(0, separator);
  const suppliedSignature = value.slice(separator + 1);
  const expiresAt = Number(expiration);
  if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) return false;
  const expectedSignature = await signature(key, expiration);
  return constantTimeEqual(suppliedSignature, expectedSignature);
}

function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.has(path);
}

export async function launchGate(c: Context<AppEnv>, next: Next): Promise<Response | void> {
  const cfg = config(c.env);
  if (!cfg.launchModeEnabled) return next();

  const path = new URL(c.req.url).pathname;
  if (isPublicPath(path)) return next();

  if (await validOwnerCookie(getCookie(c, OWNER_COOKIE), cfg.launchOwnerKey)) return next();
  return c.redirect('/lancamento', 303);
}

async function staticAsset(c: Context<AppEnv>, pathname: string): Promise<Response> {
  const url = new URL(c.req.url);
  url.pathname = pathname;
  url.search = '';
  return c.env.ASSETS.fetch(new Request(url, { method: 'GET', headers: c.req.raw.headers }));
}

export const launch = new Hono<AppEnv>();

launch.get('/lancamento', (c) => staticAsset(c, '/lancamento.html'));

launch.get('/proprietario', (c) => {
  if (!config(c.env).launchModeEnabled) return c.redirect('/', 303);
  return staticAsset(c, '/proprietario.html');
});

launch.get('/lancamento-config.json', (c) => {
  const cfg = config(c.env);
  c.header('Cache-Control', 'no-store');
  return c.json({ videoUrl: cfg.launchVideoUrl });
});

launch.post('/acesso-proprietario', async (c) => {
  const cfg = config(c.env);
  if (!cfg.launchModeEnabled) return c.redirect('/', 303);
  if (cfg.launchOwnerKey.length < 16) {
    return c.text('O acesso do proprietário ainda não foi configurado.', 503);
  }

  const form = await c.req.formData();
  const key = String(form.get('chave') || '');
  if (!constantTimeEqual(key, cfg.launchOwnerKey)) return c.redirect('/proprietario?erro=1', 303);

  const expiresAt = Date.now() + OWNER_COOKIE_DAYS * 24 * 60 * 60 * 1_000;
  setCookie(c, OWNER_COOKIE, await createOwnerCookieValue(cfg.launchOwnerKey, expiresAt), {
    path: '/',
    httpOnly: true,
    secure: cfg.cookieSecure,
    sameSite: 'Strict',
    maxAge: OWNER_COOKIE_DAYS * 24 * 60 * 60,
  });
  return c.redirect('/', 303);
});

launch.post('/sair-lancamento', (c) => {
  deleteCookie(c, OWNER_COOKIE, { path: '/' });
  return c.redirect('/lancamento', 303);
});
