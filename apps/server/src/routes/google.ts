import type { GoogleStatus } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { parseClientJson } from '../google/credentials';

const ClientBody = z.object({ json: z.string().min(1).max(20000) }).strict();
const CallbackBody = z.object({ url: z.string().max(4000) }).strict();

/** Rotas da conta Google (design §5 e §10 da change add-google-workspace-integration). */
export function googleRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/google/status', async (c) => c.json<GoogleStatus>(await ctx.google.status()))
    .put('/api/google/client', async (c) => {
      const parsed = ClientBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      // O JSON enviado nunca vai para disco, SQLite ou log: só clientId e clientSecret, no chaveiro.
      const secret = parseClientJson(parsed.data.json);
      if (!secret) return c.json({ error: 'invalid_client_json' }, 400);
      ctx.google.saveClient(secret);
      return c.body(null, 204);
    })
    .delete('/api/google/client', async (c) => {
      await ctx.google.removeClient();
      return c.body(null, 204);
    })
    .post('/api/google/connect', async (c) => {
      const authUrl = await ctx.google.connect();
      if (authUrl === null) return c.json({ error: 'client_missing' }, 409);
      return c.json({ authUrl });
    })
    // Design §6 da change add-vps-hosting: o endereço colado nunca vai para log nem para o banco.
    .post('/api/google/connect/callback', async (c) => {
      const parsed = CallbackBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const result = await ctx.google.deliverCallback(parsed.data.url);
      if (result === 'invalid_url') return c.json({ error: 'invalid_callback_url' }, 400);
      if (result === 'no_connect') return c.json({ error: 'no_connect_in_progress' }, 409);
      return c.body(null, 204);
    })
    .post('/api/google/connect/cancel', async (c) => {
      await ctx.google.cancelConnect();
      return c.body(null, 204);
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
