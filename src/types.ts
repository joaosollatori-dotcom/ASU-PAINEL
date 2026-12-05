import type { Env } from './env';
import type { Database } from './db/client';
import type { AuthContext } from './auth/context';

export type AppEnv = {
  Bindings: Env;
  Variables: {
    auth: AuthContext;
    db: Database;
    token: string | null;
    ip: string | null;
    userAgent: string;
    requestId: string;
    requestStartedAt: number;
    diagnosticStage: string;
    diagnosticStageStartedAt: number;
    diagnosticSteps: { stage: string; durationMs: number }[];
  };
};
