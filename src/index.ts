import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv } from './types';
import { config } from './env';
import { sql } from './db/client';
import { checkConstraintMessage, HttpError, unwrapDatabaseError } from './lib/errors';
import {
  accessUnitMiddleware,
  authMiddleware,
  databaseMiddleware,
  teacherClassMiddleware,
  unitMiddleware,
} from './auth/middleware';
import { core } from './routes/core';
import { enrollment } from './routes/enrollment';
import { academics } from './routes/academics';
import { resources } from './routes/resources';
import { auth } from './routes/auth';
import { access } from './routes/access';

const app = new Hono<AppEnv>();

const DATABASE_ERROR_MESSAGES: Record<string, string> = {
  '42501': 'O banco de dados bloqueou a operação por permissão ou política de acesso. Solicite ao administrador a revisão das permissões.',
  '42703': 'O banco de dados está desatualizado (coluna ausente). Aplique as migrações pendentes.',
  '42P01': 'O banco de dados está desatualizado (tabela ausente). Aplique as migrações pendentes.',
  '42P10': 'O banco de dados está desatualizado (restrição única ausente). Aplique as migrações pendentes.',
  '23502': 'Um campo obrigatório não foi preenchido no banco de dados. Preencha todos os campos obrigatórios e tente novamente.',
  '42804': 'O banco de dados tem um tipo de dado incompatível com a operação. Verifique a migração pendente ou avise o suporte.',
};

app.use(
  '/api/*',
  cors({
    origin: (origin, c) => {
      const allowed = config(c.env).allowedOrigins;
      return origin && allowed.includes(origin) ? origin : null;
    },
    credentials: true,
    allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-ASU-Unit', 'X-CSRF-Token'],
    maxAge: 3600,
  }),
);

app.use('/api/v1/*', databaseMiddleware);
app.use('/api/v1/*', authMiddleware);
app.use('/api/v1/units/:unitId/*', unitMiddleware);
app.use('/api/v1/units/:unitId', unitMiddleware);
app.use('/api/v1/access/*', accessUnitMiddleware);
app.use('/api/v1/units/:unitId/classes/:classId/*', teacherClassMiddleware);
app.use('/api/v1/units/:unitId/classes/:classId', teacherClassMiddleware);
app.use('/api/v1/units/:unitId/classes/:schoolClass/*', teacherClassMiddleware);

app.use('/health/schema', databaseMiddleware);
app.use('/health/ready', databaseMiddleware);

app.get('/health', (c) => c.json({ status: 'ok' }));
app.get('/actuator/health', (c) => c.json({ status: 'UP' }));

app.get('/health/ready', async (c) => {
  const started = Date.now();
  await c.get('db').execute(sql`SELECT 1`);
  return c.json({ status: 'ok', database: 'connected', latencyMs: Date.now() - started });
});

app.get('/health/schema', async (c) => {
  const result = await c.get('db').execute(sql`
    SELECT
      to_regclass('asu.permission_scopes') IS NOT NULL AS permission_scopes,
      to_regclass('asu.diary_days') IS NOT NULL AS diary_days,
      to_regclass('asu.diary_entries') IS NOT NULL AS diary_entries,
      to_regclass('asu.academic_calendars') IS NOT NULL AS academic_calendars,
      to_regclass('asu.class_schedules') IS NOT NULL AS class_schedules,
      to_regclass('asu.scheduled_lessons') IS NOT NULL AS scheduled_lessons,
      to_regclass('asu.lesson_plan_versions') IS NOT NULL AS lesson_plan_versions,
      to_regclass('asu.lesson_records') IS NOT NULL AS lesson_records,
      to_regclass('asu.homework_assignments') IS NOT NULL AS homework_assignments,
      to_regclass('asu.classroom_occurrences') IS NOT NULL AS classroom_occurrences
  `);
  const tables = Array.from(result as unknown as Record<string, unknown>[])[0] ?? {};
  return c.json({ ok: Object.values(tables).every(Boolean), tables });
});

app.route('/', auth);
app.route('/', access);
app.route('/', core);
app.route('/', enrollment);
app.route('/', academics);
app.route('/', resources);

app.notFound((c) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/api/')) {
    return c.json({ timestamp: new Date().toISOString(), status: 404, message: 'Rota não encontrada. Verifique o endereço ou volte ao início.', details: {} }, 404);
  }
  const index = new URL(c.req.url);
  index.pathname = '/index.html';
  index.search = '';
  return c.env.ASSETS.fetch(new Request(index, { method: 'GET', headers: c.req.raw.headers }));
});

app.onError((error, c) => {
  if (error instanceof HttpError) {
    return c.json(
      {
        timestamp: new Date().toISOString(),
        status: error.status,
        message: error.message,
        details: error.details,
      },
      error.status as 400,
    );
  }
  const databaseError = unwrapDatabaseError(error);
  if (databaseError.code === '23505' || databaseError.code === '23503' || databaseError.code === '23514') {
    console.warn('Violação de integridade:', databaseError.code, databaseError.constraint, databaseError.message);
    const message = databaseError.code === '23505'
      ? databaseError.constraint === 'enrollment_phases_unit_year_position_key'
        ? 'Já existe uma fase nesta ordem no ano letivo. Escolha outra ordem.'
        : databaseError.constraint === 'enrollment_phases_unit_year_name_key'
          ? 'Já existe uma fase com este nome no ano letivo.'
          : 'Já existe um registro com estes dados. Verifique os campos únicos.'
      : databaseError.code === '23503'
        ? 'A operação depende de um vínculo que não existe. Revise a seleção.'
        : checkConstraintMessage(databaseError.constraint);
    return c.json(
      {
        timestamp: new Date().toISOString(),
        status: 409,
        message,
        details: {},
      },
      409,
    );
  }
  console.error(error);
  if (databaseError.message) console.error(`Causa (${databaseError.code ?? 'sem código'}):`, databaseError.message);
  return c.json(
    {
      timestamp: new Date().toISOString(),
      status: 500,
      message: DATABASE_ERROR_MESSAGES[databaseError.code ?? ''] ?? 'Erro interno ao processar a solicitação. Tente novamente; se o problema persistir, avise o suporte.',
      details: {},
    },
    500,
  );
});

export default app;
