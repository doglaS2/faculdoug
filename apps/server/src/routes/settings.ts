import { settingsQuery, updateSettings, type Settings } from '@faculdoug/core';
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppContext } from '../context';

/** Metas de horas por grupo: nome do grupo → horas (0 a 10000). O tema fica no cliente. */
const SettingsBody = z
  .object({ hourTargets: z.record(z.string().min(1).max(200), z.number().finite().min(0).max(10000)).optional() })
  .strict();

export function settingsRoutes(ctx: AppContext) {
  return new Hono()
    .get('/api/settings', async (c) => c.json<Settings>(await settingsQuery(ctx.db)))
    .put('/api/settings', async (c) => {
      const parsed = SettingsBody.safeParse(await c.req.json().catch(() => null));
      if (!parsed.success) return c.json({ error: 'invalid_body' }, 400);
      return c.json<Settings>(await updateSettings(ctx.db, parsed.data));
    });
}
