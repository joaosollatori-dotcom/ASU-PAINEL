import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { AppEnv } from './types';
import { config } from './env';
import { sql } from './db/client';
import { checkConstraintMessage, HttpError, unwrapDatabaseError } from './lib/errors';
import { diagnosticErrorChain, markDiagnosticStage, requestDiagnostics } from './lib/telemetry';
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
import { launch, launchGate } from './launch/gate';

const app = new Hono<AppEnv>();

app.use('*', async (c, next) => {
  const startedAt = Date.now();
  c.set('requestId', crypto.randomUUID());
  c.set('requestStartedAt', startedAt);
  c.set('diagnosticSteps', []);
  markDiagnosticStage(c, 'request.dispatch');
  c.header('X-Request-ID', c.get('requestId'));
  await next();
  c.header('X-Request-ID', c.get('requestId'));
});

app.use('*', launchGate);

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
    exposeHeaders: ['X-Request-ID'],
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
      to_regclass('asu.classroom_occurrences') IS NOT NULL AS classroom_occurrences,
      to_regclass('asu.notification_views') IS NOT NULL AS notification_views,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'user_access' AND column_name = 'status') AS user_access_status,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'classes' AND column_name = 'group_name') AS classes_group_name,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'classes' AND column_name = 'section') AS classes_section,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'classes' AND column_name = 'evaluation_mode') AS classes_evaluation_mode,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'subjects' AND column_name = 'evaluation_mode') AS subjects_evaluation_mode,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'academic_calendars' AND column_name = 'created_by') AS academic_calendars_created_by,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'user_permission_overrides' AND column_name = 'created_by') AS user_permission_overrides_created_by,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'classroom_occurrences' AND column_name = 'kind') AS classroom_occurrences_kind,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'stock_items' AND column_name = 'variations') AS stock_items_variations,
      EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'asu' AND table_name = 'stock_items' AND column_name = 'audience') AS stock_items_audience
  `);
  const tables = Array.from(result as unknown as Record<string, unknown>[])[0] ?? {};
  return c.json({ ok: Object.values(tables).every(Boolean), tables });
});

app.route('/', auth);
app.route('/', launch);
app.route('/', access);
app.route('/', core);
app.route('/', enrollment);
app.route('/', academics);
app.route('/', resources);

app.notFound(async (c) => {
  const path = new URL(c.req.url).pathname;
  if (path.startsWith('/api/')) {
    return c.json({ timestamp: new Date().toISOString(), status: 404, message: 'Rota não encontrada. Verifique o endereço ou volte ao início.', details: {}, requestId: c.get('requestId') }, 404);
  }
  if (c.req.method === 'GET' || c.req.method === 'HEAD') {
    const asset = await c.env.ASSETS.fetch(c.req.raw);
    if (asset.status !== 404) return asset;
  }
  const index = new URL(c.req.url);
  index.pathname = '/index.html';
  index.search = '';
  return c.env.ASSETS.fetch(new Request(index, { method: 'GET', headers: c.req.raw.headers }));
});

app.onError((error, c) => {
  const diagnostics = requestDiagnostics(c);
  if (error instanceof HttpError) {
    if (error.status >= 500) {
      console.error({ event: 'http.request_failed', ...diagnostics, causes: diagnosticErrorChain(error) });
    }
    return c.json(
      {
        timestamp: new Date().toISOString(),
        status: error.status,
        message: error.message,
        details: error.details,
        requestId: diagnostics.requestId,
      },
      error.status as 400,
    );
  }
  const databaseError = unwrapDatabaseError(error);
  if (databaseError.code === '23505' || databaseError.code === '23503' || databaseError.code === '23514') {
    console.warn({ event: 'http.integrity_conflict', ...diagnostics, code: databaseError.code, constraint: databaseError.constraint });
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
        requestId: diagnostics.requestId,
      },
      409,
    );
  }
  console.error({
    event: 'http.unhandled_error',
    ...diagnostics,
    database: { code: databaseError.code, constraint: databaseError.constraint },
    causes: diagnosticErrorChain(error),
  });
  return c.json(
    {
      timestamp: new Date().toISOString(),
      status: 500,
      message: DATABASE_ERROR_MESSAGES[databaseError.code ?? ''] ?? 'Erro interno ao processar a solicitação. Tente novamente; se o problema persistir, avise o suporte.',
      details: {},
      requestId: diagnostics.requestId,
    },
    500,
  );
});

export default app;
