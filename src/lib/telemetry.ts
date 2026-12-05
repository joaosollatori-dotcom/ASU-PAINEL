import type { Context } from 'hono';
import type { AppEnv } from '../types';

type DiagnosticError = {
  name: string;
  message?: string;
  code?: string;
  constraint?: string;
  schema?: string;
  table?: string;
  column?: string;
  stack?: string[];
};

function redact(value: string): string {
  return value
    .replace(/Failed query:[\s\S]*$/i, '[query redigida]')
    .replace(/\bBearer\s+[^\s,;]+/gi, 'Bearer [redigido]')
    .replace(/\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g, '[token redigido]')
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[e-mail redigido]')
    .replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi, '[id redigido]')
    .replace(/Key \(([^)]+)\)=\(([^)]*)\)/gi, 'Key ($1)=([valor redigido])');
}

export function markDiagnosticStage(c: Context<AppEnv>, stage: string): void {
  const now = Date.now();
  const current = c.get('diagnosticStage');
  if (current) {
    const steps = c.get('diagnosticSteps') ?? [];
    steps.push({ stage: current, durationMs: Math.max(0, now - (c.get('diagnosticStageStartedAt') ?? now)) });
    c.set('diagnosticSteps', steps);
  }
  c.set('diagnosticStage', stage);
  c.set('diagnosticStageStartedAt', now);
}

export function requestDiagnostics(c: Context<AppEnv>) {
  const now = Date.now();
  const stage = c.get('diagnosticStage');
  const steps = [...(c.get('diagnosticSteps') ?? [])];
  if (stage) {
    steps.push({ stage, durationMs: Math.max(0, now - (c.get('diagnosticStageStartedAt') ?? now)) });
  }
  return {
    requestId: c.get('requestId'),
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    cfRay: c.req.header('CF-Ray') ?? null,
    durationMs: Math.max(0, now - (c.get('requestStartedAt') ?? now)),
    steps,
  };
}

export function diagnosticErrorChain(error: unknown): DiagnosticError[] {
  const chain: DiagnosticError[] = [];
  const seen = new Set<unknown>();
  let current: unknown = error;
  while (current && chain.length < 6 && !seen.has(current)) {
    seen.add(current);
    const candidate = current as Record<string, unknown>;
    const item: DiagnosticError = {
      name: typeof candidate.name === 'string' ? candidate.name : 'Error',
    };
    if (typeof candidate.message === 'string') item.message = redact(candidate.message).slice(0, 700);
    for (const field of ['code', 'constraint', 'schema', 'table', 'column'] as const) {
      if (typeof candidate[field] === 'string') item[field] = candidate[field] as string;
    }
    if (typeof candidate.stack === 'string') {
      item.stack = candidate.stack.split('\n').slice(1, 9).map((line) => redact(line).slice(0, 300));
    }
    chain.push(item);
    current = candidate.cause;
  }
  return chain;
}

export function logSchemaBootstrapFailure(stage: string, error: unknown): void {
  console.error({ event: 'schema_bootstrap_failed', stage, causes: diagnosticErrorChain(error) });
}
