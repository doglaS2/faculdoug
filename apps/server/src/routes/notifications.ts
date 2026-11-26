import { markNotificationsRead, notificationsQuery } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

const ReadBody = z.union([
  z.object({ ids: z.array(z.number().int().positive()).max(1000) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);

export function notificationsRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/notifications', async (c) => {
      const unread = c.req.query('unread') ?? '0';
      if (unread !== '0' && unread !== '1') return c.json({ error: 'invalid_query' }, 400);
      return c.json(await notificationsQuery(ctx.db, { unreadOnly: unread === '1' }));
    })
    .post('/api/notifications/read', async (c) => {
      const parsed = ReadBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const at = Math.floor(Date.now() / 1000);
      await ctx.db.transaction((tx) => markNotificationsRead(tx, 'all' in parsed.data ? 'all' : parsed.data.ids, at));
      return c.body(null, 204);
    });
}
