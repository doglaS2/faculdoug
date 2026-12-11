import { lastFinishedSyncRun, toSyncRun, type SyncRun, type SyncRunRow, type SyncStatus } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';

function toRun(row: SyncRunRow | undefined): SyncRun | undefined {
  return row ? toSyncRun(row) : undefined;
}

/** Rotas de sincronização (design.md §7.4 e §7.5). */
export function syncRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/sync/status', async (c) => {
      const moodle = toRun(await lastFinishedSyncRun(ctx.db, 'moodle'));
      const guri = toRun(await lastFinishedSyncRun(ctx.db, 'guri'));
      const google = toRun(await lastFinishedSyncRun(ctx.db, 'google'));
      const next = ctx.scheduler.nextRunAt;
      return c.json<SyncStatus>({
        running: ctx.scheduler.running,
        lastRun: { ...(moodle ? { moodle } : {}), ...(guri ? { guri } : {}), ...(google ? { google } : {}) },
        nextRunAt: next === null ? null : new Date(next).toISOString(),
        authProblem: ctx.authProblem,
      });
    })
    .post('/api/sync', (c) => {
      // O botão Sincronizar também dispara o Google quando conectado e sem pausa, sem mudar a resposta.
      ctx.google.scheduler.trigger('manual');
      const result = ctx.scheduler.manual();
      if (result === 'already_running') return c.json({ error: 'already_running' }, 409);
      if (result === 'too_soon') return c.json({ error: 'too_soon' }, 429);
      return c.json({ started: true }, 202);
    });
}
