import type { SyncStatus } from '@faculdoug/core';
import { Hono } from 'hono';

/** Stub de design.md §7.5 (Fase 0 até a F1.5): status fixo, sem agendador. */
export function syncRoutes() {
  return new Hono().get('/api/sync/status', (c) =>
    c.json<SyncStatus>({ running: false, lastRun: {}, nextRunAt: null, authProblem: { moodle: null, guri: null } }),
  );
}

