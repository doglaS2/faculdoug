import { setChatMarkRead, type GoogleStatus } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { redirectUriFor } from '../google/redirect';
import { smallBody } from './small-body';

/** Corpo da chave "Marcar como lida no Google ao abrir a conversa" (add-chat-read-sync §5.2). */
const ChatMarkReadBody = z.object({ enabled: z.boolean() }).strict();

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
    })
    .put('/api/google/chat-mark-read', smallBody(), async (c) => {
      const parsed = ChatMarkReadBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      await setChatMarkRead(ctx.db, parsed.data.enabled);
      return c.body(null, 204);
    });
}
