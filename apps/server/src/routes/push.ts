// Rotas de push do aluno (design §9.3 da change add-push-notifications). Tudo preso ao aluno do contexto: o app dele
// não acessa o registro, só `ctx.pushSubscriptions` e `ctx.pushStudent`.
import { getPushPrefs, setPushPrefs, type PushPrefs } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';
import { validSubscriptionKeys } from '../push/subscriptions';
import { smallBody } from './small-body';

const HALF_HOUR = /^(?:[01]\d|2[0-3]):(?:00|30)$/;
const Bool = z.boolean();

const PrefsBody = z
  .object({
    types: z
      .object({ deadline: Bool, new_activity: Bool, grade: Bool, library: Bool, chat_dm: Bool, morning: Bool, connection: Bool })
      .strict(),
    chatExcerpt: Bool,
    quiet: z.object({ enabled: Bool, start: z.string().regex(HALF_HOUR), end: z.string().regex(HALF_HOUR) }).strict(),
  })
  .strict()
  .refine((p) => p.quiet.start !== p.quiet.end);

const SubscribeBody = z
  .object({
    endpoint: z.string().min(1).max(1024),
    keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }).strict(),
    label: z.string().max(200),
  })
  .strict();

const TestBody = z.object({ id: z.string().regex(/^[0-9a-f]{64}$/) }).strict();
const DEVICE_ID = /^[0-9a-f]{64}$/;

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function pushRoutes(ctx: AppContext) {
  const disabled = { error: 'push_disabled' } as const;

  return new Hono()
    .get('/api/push/config', (c) => c.json({ enabled: ctx.pushStudent !== null, publicKey: ctx.pushStudent?.publicKey ?? null }))
    .get('/api/push/settings', async (c) => {
      const devices = (await ctx.pushSubscriptions.list()).map((d) => ({ id: d.id, label: d.label, createdAt: d.created_at, lastSuccessAt: d.last_success_at }));
      return c.json({ prefs: await getPushPrefs(ctx.db), devices });
    })
    .put('/api/push/settings', smallBody(), async (c) => {
      const parsed = PrefsBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_prefs' }, 400);
      const prefs: PushPrefs = parsed.data;
      await setPushPrefs(ctx.db, prefs);
      await ctx.pushStudent?.refresh();
      return c.json({ prefs });
    })
    .post('/api/push/subscriptions', smallBody(), async (c) => {
      const push = ctx.pushStudent;
      if (push === null) return c.json(disabled, 503);
      const parsed = SubscribeBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      const { endpoint, keys, label } = parsed.data;
      if (!push.allowsEndpoint(endpoint)) return c.json({ error: 'invalid_endpoint' }, 400);
      if (!validSubscriptionKeys(keys.p256dh, keys.auth)) return c.json({ error: 'invalid_keys' }, 400);
      const { id, created } = await ctx.pushSubscriptions.upsert({ endpoint, p256dh: keys.p256dh, auth: keys.auth, label }, nowSeconds());
      await push.refresh();
      return c.json({ id }, created ? 201 : 200);
    })
    .delete('/api/push/subscriptions/:id', async (c) => {
      const id = c.req.param('id');
      if (!DEVICE_ID.test(id) || !(await ctx.pushSubscriptions.remove(id))) return c.json({ error: 'not_found' }, 404);
      await ctx.pushStudent?.refresh();
      return c.body(null, 204);
    })
    .post('/api/push/test', smallBody(), async (c) => {
      const push = ctx.pushStudent;
      if (push === null) return c.json(disabled, 503);
      const parsed = TestBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      if (!(await ctx.pushSubscriptions.list()).some((d) => d.id === parsed.data.id)) return c.json({ error: 'not_found' }, 404);
      const r = await push.sendTest(parsed.data.id, nowSeconds());
      if (r === 'too_soon') return c.json({ error: 'too_soon' }, 429);
      return c.json(r, 202);
    })
    .post('/api/push/presence', (c) => {
      ctx.pushStudent?.touchPresence(nowSeconds());
      return c.body(null, 204);
    });
}
