import type { GoogleStatus } from '@faculdoug/core';
import { Hono } from 'hono';
import type { AppContext } from '../context';
import { redirectUriFor } from '../google/redirect';

/** Rotas de aluno da conta Google (design §10.3 da change add-multi-user-sessions). O cliente OAuth é do admin. */
export function googleRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/google/status', async (c) => c.json<GoogleStatus>(await ctx.google.status()))
    .post('/api/google/connect', async (c) => {
      const authUrl = await ctx.google.startConnect(redirectUriFor(c, ctx.config));
      if (authUrl === null) return c.json({ error: 'client_missing' }, 409);
      return c.json({ authUrl });
    })
    .delete('/api/google/connection', async (c) => {
      await ctx.google.disconnect();
      return c.body(null, 204);
    })
    .post('/api/google/sync', (c) => {
      if (ctx.google.scheduler.running) return c.json({ error: 'already_running' }, 409);
      if (!ctx.google.scheduler.trigger('manual')) return c.json({ error: 'not_connected' }, 409);
      return c.json({ started: true }, 202);
    });
}
